pub(crate) struct ServiceCatalogEntry {
    pub id: &'static str,
    pub display_name: &'static str,
    pub category: &'static str,
    pub proc_matches: &'static [&'static str],
    pub unit_matches: &'static [&'static str],
}

/// Zero-allocation process matcher checking `comm` and the executable argv[0] basename
/// (avoiding false positives from editing config files like `vim /etc/nginx/nginx.conf`).
pub(crate) fn matches_proc(entry_id: &str, needle: &str, comm_low: &str, args_low: &str) -> bool {
    if comm_low == needle {
        return true;
    }
    if let Some(rest) = comm_low.strip_prefix(needle)
        && rest.starts_with('-')
    {
        return true;
    }
    let argv0 = args_low.split_whitespace().next().unwrap_or("");
    let exe_base = argv0
        .rsplit('/')
        .next()
        .unwrap_or(argv0)
        .trim_end_matches(':');
    if exe_base == needle
        || exe_base
            .strip_prefix(needle)
            .is_some_and(|rest| rest.starts_with('-'))
    {
        return true;
    }
    match entry_id {
        "x-ui" => exe_base.contains("x-ui") || comm_low.contains("x-ui"),
        "sing-box" => exe_base == "sing-box",
        "hysteria" => exe_base.starts_with("hysteria"),
        _ => false,
    }
}

/// Zero-allocation systemd unit matcher replacing `format!("{u}@")`.
pub(crate) fn matches_unit(unit: &str, pattern: &str) -> bool {
    if pattern.ends_with('@') {
        unit.starts_with(pattern)
    } else if unit == pattern {
        true
    } else if let Some(rest) = unit.strip_prefix(pattern) {
        rest.starts_with('@')
    } else {
        false
    }
}

pub(crate) const SERVICE_CATALOG: &[ServiceCatalogEntry] = &[
    // Proxy / VPN / Tunnel Services
    ServiceCatalogEntry {
        id: "xray",
        display_name: "Xray",
        category: "proxy",
        proc_matches: &["xray"],
        unit_matches: &["xray"],
    },
    ServiceCatalogEntry {
        id: "v2ray",
        display_name: "V2Ray",
        category: "proxy",
        proc_matches: &["v2ray"],
        unit_matches: &["v2ray"],
    },
    ServiceCatalogEntry {
        id: "sing-box",
        display_name: "sing-box",
        category: "proxy",
        proc_matches: &["sing-box"],
        unit_matches: &["sing-box"],
    },
    ServiceCatalogEntry {
        id: "hysteria",
        display_name: "Hysteria",
        category: "proxy",
        proc_matches: &["hysteria"],
        unit_matches: &["hysteria", "hysteria-server"],
    },
    ServiceCatalogEntry {
        id: "trojan",
        display_name: "Trojan",
        category: "proxy",
        proc_matches: &["trojan", "trojan-go"],
        unit_matches: &["trojan", "trojan-go"],
    },
    ServiceCatalogEntry {
        id: "mihomo",
        display_name: "Clash / Mihomo",
        category: "proxy",
        proc_matches: &["mihomo", "clash"],
        unit_matches: &["mihomo", "clash"],
    },
    ServiceCatalogEntry {
        id: "shadowsocks",
        display_name: "Shadowsocks",
        category: "proxy",
        proc_matches: &["ss-server", "ssserver", "sslocal", "shadowsocks"],
        unit_matches: &["shadowsocks", "ss-server", "ssserver"],
    },
    ServiceCatalogEntry {
        id: "x-ui",
        display_name: "3x-ui / x-ui",
        category: "proxy",
        proc_matches: &["x-ui", "3x-ui"],
        unit_matches: &["x-ui", "3x-ui"],
    },
    ServiceCatalogEntry {
        id: "wireguard",
        display_name: "WireGuard",
        category: "proxy",
        proc_matches: &["wireguard-go", "boringtun"],
        unit_matches: &["wg-quick@"],
    },
    ServiceCatalogEntry {
        id: "openvpn",
        display_name: "OpenVPN",
        category: "proxy",
        proc_matches: &["openvpn"],
        unit_matches: &["openvpn"],
    },
    ServiceCatalogEntry {
        id: "tailscale",
        display_name: "Tailscale",
        category: "proxy",
        proc_matches: &["tailscaled"],
        unit_matches: &["tailscaled"],
    },
    ServiceCatalogEntry {
        id: "cloudflared",
        display_name: "Cloudflared",
        category: "proxy",
        proc_matches: &["cloudflared"],
        unit_matches: &["cloudflared"],
    },
    ServiceCatalogEntry {
        id: "frp",
        display_name: "FRP Tunnel",
        category: "proxy",
        proc_matches: &["frps", "frpc"],
        unit_matches: &["frps", "frpc"],
    },
    ServiceCatalogEntry {
        id: "gost",
        display_name: "GOST",
        category: "proxy",
        proc_matches: &["gost"],
        unit_matches: &["gost"],
    },
    ServiceCatalogEntry {
        id: "snell",
        display_name: "Snell",
        category: "proxy",
        proc_matches: &["snell-server"],
        unit_matches: &["snell"],
    },
    ServiceCatalogEntry {
        id: "tuic",
        display_name: "TUIC",
        category: "proxy",
        proc_matches: &["tuic-server", "tuic"],
        unit_matches: &["tuic"],
    },
    // Web & Reverse Proxies
    ServiceCatalogEntry {
        id: "nginx",
        display_name: "Nginx",
        category: "web",
        proc_matches: &["nginx", "openresty"],
        unit_matches: &["nginx", "openresty"],
    },
    ServiceCatalogEntry {
        id: "caddy",
        display_name: "Caddy",
        category: "web",
        proc_matches: &["caddy"],
        unit_matches: &["caddy"],
    },
    ServiceCatalogEntry {
        id: "apache",
        display_name: "Apache",
        category: "web",
        proc_matches: &["apache2", "httpd"],
        unit_matches: &["apache2", "httpd"],
    },
    ServiceCatalogEntry {
        id: "haproxy",
        display_name: "HAProxy",
        category: "web",
        proc_matches: &["haproxy"],
        unit_matches: &["haproxy"],
    },
    ServiceCatalogEntry {
        id: "traefik",
        display_name: "Traefik",
        category: "web",
        proc_matches: &["traefik"],
        unit_matches: &["traefik"],
    },
    // Containers & Orchestration
    ServiceCatalogEntry {
        id: "docker",
        display_name: "Docker",
        category: "container",
        proc_matches: &["dockerd"],
        unit_matches: &["docker"],
    },
    ServiceCatalogEntry {
        id: "containerd",
        display_name: "containerd",
        category: "container",
        proc_matches: &["containerd"],
        unit_matches: &["containerd"],
    },
    ServiceCatalogEntry {
        id: "k3s",
        display_name: "K3s / K8s",
        category: "container",
        proc_matches: &["k3s", "kubelet"],
        unit_matches: &["k3s", "kubelet"],
    },
    ServiceCatalogEntry {
        id: "podman",
        display_name: "Podman",
        category: "container",
        proc_matches: &["podman"],
        unit_matches: &["podman"],
    },
    // Databases & Caches
    ServiceCatalogEntry {
        id: "postgres",
        display_name: "PostgreSQL",
        category: "database",
        proc_matches: &["postgres", "postmaster"],
        unit_matches: &["postgresql"],
    },
    ServiceCatalogEntry {
        id: "mysql",
        display_name: "MySQL / MariaDB",
        category: "database",
        proc_matches: &["mysqld", "mariadbd"],
        unit_matches: &["mysql", "mariadb"],
    },
    ServiceCatalogEntry {
        id: "redis",
        display_name: "Redis",
        category: "database",
        proc_matches: &["redis-server", "valkey-server"],
        unit_matches: &["redis", "redis-server", "valkey"],
    },
    ServiceCatalogEntry {
        id: "mongodb",
        display_name: "MongoDB",
        category: "database",
        proc_matches: &["mongod"],
        unit_matches: &["mongod"],
    },
    ServiceCatalogEntry {
        id: "clickhouse",
        display_name: "ClickHouse",
        category: "database",
        proc_matches: &["clickhouse-server"],
        unit_matches: &["clickhouse-server"],
    },
    // Core System / Panels / Runtimes
    ServiceCatalogEntry {
        id: "sshd",
        display_name: "OpenSSH",
        category: "system",
        proc_matches: &["sshd"],
        unit_matches: &["ssh", "sshd"],
    },
    ServiceCatalogEntry {
        id: "fail2ban",
        display_name: "Fail2ban",
        category: "system",
        proc_matches: &["fail2ban-server"],
        unit_matches: &["fail2ban"],
    },
    ServiceCatalogEntry {
        id: "1panel",
        display_name: "1Panel",
        category: "system",
        proc_matches: &["1panel"],
        unit_matches: &["1panel"],
    },
    ServiceCatalogEntry {
        id: "php-fpm",
        display_name: "PHP-FPM",
        category: "system",
        proc_matches: &["php-fpm"],
        unit_matches: &["php-fpm", "php8"],
    },
    ServiceCatalogEntry {
        id: "pm2",
        display_name: "PM2",
        category: "system",
        proc_matches: &["pm2"],
        unit_matches: &["pm2"],
    },
];
