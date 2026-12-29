use crate::models::{GeoStatus, ServerTelemetry};
use crate::monitor::scripts::GEO_HTTPS_CMD;
use crate::ssh::SshSession;
use dashmap::DashMap;
use maxminddb::{Reader, path};
use serde::Deserialize;
use std::net::IpAddr;
use std::sync::{Arc, LazyLock, OnceLock};
use std::time::{Duration, Instant};

// sapics/ip-location-db, server-country (PDDL 1.0). See README for provenance.
static COUNTRIES: LazyLock<Option<Reader<&[u8]>>> =
    LazyLock::new(|| Reader::from_source(&include_bytes!("server-country.mmdb")[..]).ok());

fn local_address(ip: IpAddr) -> bool {
    let ip = ip.to_canonical();
    ip.is_loopback()
        || ip.is_unspecified()
        || match ip {
            IpAddr::V4(v) => {
                v.is_private() || v.is_link_local() || matches!(v.octets(), [100, 64..=127, ..])
            }
            IpAddr::V6(v) => v.is_unique_local() || v.is_unicast_link_local(),
        }
}

fn country_code(ip: IpAddr) -> Option<&'static str> {
    let ip = ip.to_canonical();
    let reserved = match ip {
        IpAddr::V4(v) => {
            v.is_documentation()
                || matches!(v.octets(), [0, ..] | [198, 18..=19, ..] | [240..=255, ..])
        }
        IpAddr::V6(v) => matches!(v.segments(), [0x2001, 0xdb8, ..]),
    };
    if local_address(ip) || ip.is_multicast() || reserved {
        return None;
    }
    COUNTRIES
        .as_ref()?
        .lookup(ip)
        .ok()?
        .decode_path::<&str>(&path!["country", "iso_code"])
        .ok()?
}

#[derive(Deserialize)]
struct Location {
    ip: IpAddr,
    country: String,
    #[serde(default)]
    city: String,
    #[serde(default)]
    region: String,
    #[serde(default)]
    org: String,
}

impl Location {
    fn parse(output: &str) -> Option<Self> {
        let mut loc: Self = serde_json::from_str(output.trim()).ok()?;
        loc.country = loc.country.trim().to_ascii_uppercase();
        if loc.country.len() != 2 || !loc.country.bytes().all(|c| c.is_ascii_uppercase()) {
            return None;
        }
        Some(loc)
    }
}

struct FailedLookup {
    at: Instant,
    status: GeoStatus,
}

impl FailedLookup {
    fn retry_due(&self, now: Instant) -> bool {
        let delay = if self.status == GeoStatus::MissingTool {
            600
        } else {
            60
        };
        now.duration_since(self.at) >= Duration::from_secs(delay)
    }
}

type Lookup = OnceLock<Result<Location, FailedLookup>>;

#[derive(Default)]
pub(super) struct GeoCache(DashMap<String, Arc<Lookup>>);

impl GeoCache {
    pub fn clear_session(&self, sid: &str) {
        self.0.remove(sid);
    }

    pub fn clear(&self) {
        self.0.clear();
    }

    // Each task owns only its result slot. Late results cannot restore removed sessions.
    fn lookup(&self, session: &Arc<SshSession>) -> Arc<Lookup> {
        let start = || {
            let slot = Arc::new(Lookup::new());
            let result = Arc::clone(&slot);
            let session = Arc::clone(session);
            tokio::spawn(async move {
                let response = session
                    .exec_command(GEO_HTTPS_CMD, Duration::from_secs(8))
                    .await;
                let outcome = match response {
                    Ok((out, 0)) => Location::parse(&out).ok_or(GeoStatus::Failed),
                    Ok((_, 127)) => Err(GeoStatus::MissingTool),
                    _ => Err(GeoStatus::Failed),
                };
                let _ = result.set(outcome.map_err(|status| FailedLookup {
                    at: Instant::now(),
                    status,
                }));
            });
            slot
        };
        self.0
            .entry(session.info.session_id.clone())
            .and_modify(|slot| {
                if matches!(slot.get(), Some(Err(err)) if err.retry_due(Instant::now())) {
                    *slot = start();
                }
            })
            .or_insert_with(start)
            .clone()
    }

    pub fn populate(&self, session: &Arc<SshSession>, enabled: bool, snap: &mut ServerTelemetry) {
        if enabled {
            match self.lookup(session).get() {
                Some(Ok(loc)) => {
                    snap.geo_status = GeoStatus::Online;
                    snap.public_ip = loc.ip.to_string();
                    snap.geo_country_code.clone_from(&loc.country);
                    snap.geo_region.clone_from(&loc.region);
                    snap.geo_city.clone_from(&loc.city);
                    snap.geo_isp.clone_from(&loc.org);
                    return;
                }
                Some(Err(err)) => snap.geo_status = err.status,
                None => snap.geo_status = GeoStatus::Pending,
            }
        } else {
            self.clear_session(&session.info.session_id);
        }

        let interface = snap.private_ip.parse().ok();
        let endpoint = session
            .target_ip
            .filter(|ip| !local_address(*ip))
            .or_else(|| interface.filter(|ip| country_code(*ip).is_some()))
            .or(session.target_ip)
            .or(interface);
        if let Some(ip) = endpoint {
            snap.geo_local = local_address(ip);
            snap.public_ip = ip.to_string();
            if let Some(code) = country_code(ip) {
                snap.geo_country_code = code.to_owned();
            }
        } else {
            snap.public_ip.clone_from(&session.info.hostname);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offline_country_handles_both_families_and_excludes_non_public_addresses() {
        assert_eq!(country_code("54.248.10.22".parse().unwrap()), Some("JP"));
        assert_eq!(
            country_code("::ffff:54.248.10.22".parse().unwrap()),
            Some("JP")
        );
        assert!(country_code("2606:4700:4700::1111".parse().unwrap()).is_some());
        for ip in [
            "127.0.0.1",
            "10.1.2.3",
            "100.64.1.2",
            "192.168.1.1",
            "203.0.113.5",
            "::1",
            "fd00::1",
            "fe80::2",
            "2001:db8::1",
        ] {
            assert_eq!(country_code(ip.parse().unwrap()), None, "{ip}");
        }
    }

    #[test]
    fn rejects_invalid_results_and_retries_after_a_cooldown() {
        for output in [
            "",
            "<html>",
            r#"{"status":429}"#,
            r#"{"ip":"8.8.8.8","country":""}"#,
        ] {
            assert!(Location::parse(output).is_none());
        }
        let at = Instant::now();
        let err = FailedLookup {
            at,
            status: GeoStatus::Failed,
        };
        assert!(!err.retry_due(at + Duration::from_secs(59)));
        assert!(err.retry_due(at + Duration::from_secs(60)));
    }
}
