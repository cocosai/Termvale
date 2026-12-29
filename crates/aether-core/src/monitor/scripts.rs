/// Fast 2s live telemetry probe supporting Linux (`/proc`), BusyBox/Alpine, ARM64, and macOS/BSD fallbacks.
/// Avoids POSIX pipeline exit-code masking (`cmd | filter || fallback`) by checking captured non-empty output.
pub(crate) const TELEMETRY_CMD: &str = r#"sh -c '
echo "===HOST==="
hostname 2>/dev/null || uname -n
echo "===OS==="
OS=""
if [ -r /etc/os-release ]; then
  OS=$(grep -m1 "^PRETTY_NAME=" /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d "\"")
fi
if [ -z "$OS" ] && command -v sw_vers >/dev/null 2>&1; then
  OS="$(sw_vers -productName 2>/dev/null) $(sw_vers -productVersion 2>/dev/null)"
fi
if [ -z "$OS" ]; then
  OS=$(uname -sr 2>/dev/null)
fi
echo "$OS"
echo "===UPTIME==="
if [ -r /proc/uptime ]; then
  cat /proc/uptime 2>/dev/null
elif command -v sysctl >/dev/null 2>&1; then
  BOOT=$(sysctl -n kern.boottime 2>/dev/null | sed -n "s/.*sec = \([0-9]*\).*/\1/p")
  NOW=$(date +%s 2>/dev/null)
  if [ -n "$BOOT" ] && [ -n "$NOW" ]; then echo "$((NOW - BOOT)) 0"; else echo "0 0"; fi
else
  echo "0 0"
fi
echo "===CORES==="
nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || grep -c ^processor /proc/cpuinfo 2>/dev/null || echo 1
echo "===STAT==="
head -n1 /proc/stat 2>/dev/null || true
echo "===LOAD==="
if [ -r /proc/loadavg ]; then
  cat /proc/loadavg 2>/dev/null
elif command -v sysctl >/dev/null 2>&1; then
  sysctl -n vm.loadavg 2>/dev/null | tr -d "{}"
else
  echo "0 0 0"
fi
echo "===MEM==="
if [ -r /proc/meminfo ]; then
  cat /proc/meminfo 2>/dev/null
elif command -v sysctl >/dev/null 2>&1; then
  TOT=$(sysctl -n hw.memsize 2>/dev/null || sysctl -n hw.physmem 2>/dev/null || echo 0)
  echo "MemTotal: $((TOT / 1024)) kB"
  if command -v vm_stat >/dev/null 2>&1; then
    PSZ=$(sysctl -n hw.pagesize 2>/dev/null || echo 4096)
    AVAIL_P=$(vm_stat 2>/dev/null | awk "/Pages free|Pages inactive|Pages speculative/{gsub(/[^0-9]/,\"\",\$NF); s+=\$NF} END{print s+0}")
    if [ -n "$AVAIL_P" ] && [ "$AVAIL_P" -gt 0 ] 2>/dev/null; then
      echo "MemAvailable: $((AVAIL_P * PSZ / 1024)) kB"
    fi
  fi
fi
echo "===NET==="
cat /proc/net/dev 2>/dev/null || true
echo "===DF==="
df -kP 2>/dev/null | tail -n +2 || true
echo "===PS==="
PSOUT=$(ps -eo pid=,user=,pcpu=,pmem=,rss=,stat=,args= --sort=-pcpu 2>/dev/null | head -n 45)
if [ -z "$PSOUT" ]; then
  PSOUT=$(ps -axo pid=,user=,%cpu=,%mem=,rss=,state=,command= 2>/dev/null | sort -k3 -rn | head -n 45)
fi
if [ -z "$PSOUT" ]; then
  PSOUT=$(ps -eo pid=,user=,pcpu=,pmem=,rss=,stat=,comm= 2>/dev/null | head -n 45)
fi
if [ -z "$PSOUT" ]; then
  PSOUT=$(ps -o pid,user,rss,stat,args 2>/dev/null | tail -n +2 | awk "{pid=\$1; usr=\$2; rss=\$3; st=\$4; \$1=\$2=\$3=\$4=\"\"; print pid, usr, \"0.0\", \"0.0\", rss, st, \$0}" | head -n 45)
fi
printf "%s\n" "$PSOUT"
'"#;

/// Collected ONCE per session — pure local hardware/OS/NIC facts with ZERO outbound internet calls.
pub(crate) const META_CMD: &str = r#"sh -c '
echo "===KERNEL==="
uname -r 2>/dev/null || true
echo "===ARCH==="
uname -m 2>/dev/null || true
echo "===CPUMODEL==="
CPU=""
if [ -r /proc/cpuinfo ]; then
  CPU=$(grep -m1 "model name" /proc/cpuinfo 2>/dev/null | cut -d: -f2- | sed "s/^[[:space:]]*//")
fi
if [ -z "$CPU" ] && command -v sysctl >/dev/null 2>&1; then
  CPU=$(sysctl -n machdep.cpu.brand_string 2>/dev/null || sysctl -n hw.model 2>/dev/null || true)
fi
if [ -z "$CPU" ] && command -v lscpu >/dev/null 2>&1; then
  CPU=$(lscpu 2>/dev/null | awk -F: "/Model name/{gsub(/^[ \t]+/,\"\",\$2); print \$2; exit}")
fi
echo "$CPU"
echo "===VIRT==="
systemd-detect-virt 2>/dev/null || (grep -q docker /proc/1/cgroup 2>/dev/null && echo docker) || true
echo "===PRIVIP==="
PIP=""
if command -v hostname >/dev/null 2>&1; then
  PIP=$(hostname -I 2>/dev/null | awk "{print \$1}")
fi
if [ -z "$PIP" ] && command -v ipconfig >/dev/null 2>&1; then
  PIP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)
fi
if [ -z "$PIP" ] && command -v ip >/dev/null 2>&1; then
  PIP=$(ip -o -4 addr show scope global 2>/dev/null | awk "{split(\$4,a,\"/\"); print a[1]; exit}")
fi
echo "$PIP"
NIC=$(ip route show default 2>/dev/null | awk "{for(i=1;i<=NF;i++) if(\$i==\"dev\"){print \$(i+1); exit}}")
if [ -z "$NIC" ]; then
  NIC=$(ls /sys/class/net 2>/dev/null | grep -v "^lo$" | head -n1)
fi
echo "===NIC==="
echo "$NIC"
echo "===SPEED==="
if [ -n "$NIC" ]; then
  SPD=$(cat "/sys/class/net/$NIC/speed" 2>/dev/null || true)
  if [ -n "$SPD" ] && [ "$SPD" -gt 0 ] 2>/dev/null; then
    echo "$SPD"
  elif command -v ethtool >/dev/null 2>&1; then
    ethtool "$NIC" 2>/dev/null | awk "/Speed:/{print \$2; exit}"
  fi
fi
'"#;

/// Optional HTTPS-only Geo-IP lookup (ONLY executed when explicitly enabled in Settings).
pub(crate) const GEO_HTTPS_CMD: &str = r#"sh -c '
if command -v curl >/dev/null 2>&1; then
  exec curl -qfsS --max-time 6 "https://ipinfo.io/json"
elif command -v wget >/dev/null 2>&1; then
  exec wget -qO- -T 6 "https://ipinfo.io/json"
else
  exit 127
fi
'"#;

/// Collected on connect and refreshed every 15s (services, VPN/proxy daemons, ports, Docker containers & images).
pub(crate) const SERVICES_CMD: &str = r#"sh -c '
echo "===ALLPS==="
(ps -eo pid=,rss=,comm=,args= 2>/dev/null || ps -o pid,rss,comm,args 2>/dev/null | tail -n +2) || true
echo "===PORTS==="
ss -tulnp 2>/dev/null || netstat -tulnp 2>/dev/null || true
echo "===SYSTEMD==="
systemctl list-units --type=service --all --no-pager --no-legend 2>/dev/null | head -n 160 || true
echo "===WG==="
ip -o link show type wireguard 2>/dev/null || true
if command -v docker >/dev/null 2>&1; then
  echo "===DOCKER_OK==="
  if command -v timeout >/dev/null 2>&1; then T="timeout 3"; else T=""; fi
  echo "===DOCKER_PS==="
  ($T docker ps -a --format "{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.State}}\t{{.Status}}\t{{.Ports}}" 2>/dev/null | head -n 40) || true
  echo "===DOCKER_IMG==="
  ($T docker images --format "{{.Repository}}\t{{.Tag}}\t{{.ID}}\t{{.Size}}" 2>/dev/null | head -n 30) || true
fi
'"#;
