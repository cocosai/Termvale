import type { Locale, Snippet } from "../types/api";

export type CommandItem = Pick<
  Snippet,
  "id" | "name" | "category" | "description" | "command" | "autoEnter"
>;

const groups: { zh: string; en: string; rows: [string, string, string][] }[] = [
  {
    zh: "系统",
    en: "System",
    rows: [
      ["运行时间与平均负载", "Uptime and load averages", "uptime"],
      ["系统发行版", "Linux distribution", "cat /etc/os-release"],
      ["内核版本与架构", "Kernel and architecture", "uname -srmo"],
      ["本地时间与时区", "Local time and time zone", "date '+%F %T %Z %z'"],
    ],
  },
  {
    zh: "性能",
    en: "Performance",
    rows: [
      ["内存与交换空间", "Memory and swap usage", "free -h"],
      ["CPU 型号与核心数", "CPU model and cores", "lscpu"],
      [
        "CPU 占用最高的进程",
        "Top CPU consumers",
        "ps -eo pid,comm,%cpu,%mem --sort=-%cpu | head -n 11",
      ],
      [
        "内存占用最高的进程",
        "Top memory consumers",
        "ps -eo pid,comm,rss,%mem --sort=-rss | head -n 11",
      ],
      ["虚拟内存与 I/O 采样", "Memory and I/O samples", "vmstat 1 5"],
    ],
  },
  {
    zh: "磁盘",
    en: "Disk",
    rows: [
      ["磁盘空间与文件系统", "Disk usage and filesystem types", "df -hT"],
      ["磁盘 inode 用量", "Filesystem inode usage", "df -ih"],
      [
        "块设备与挂载点",
        "Block devices and mounts",
        "lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT",
      ],
      ["当前目录空间占用", "Current directory size", "du -sh ."],
      ["当前目录所在分区", "Filesystem for this directory", "findmnt -T ."],
    ],
  },
  {
    zh: "网络",
    en: "Network",
    rows: [
      ["网卡流量统计", "Interface traffic counters", "ip -s link"],
      ["TCP 与 UDP 统计", "TCP and UDP statistics", "ss -s"],
      ["网络协议统计", "Protocol counters", "nstat -az | head -n 30"],
    ],
  },
  {
    zh: "服务与日志",
    en: "Services",
    rows: [
      [
        "失败的 systemd 服务",
        "Failed systemd services",
        "systemctl --failed --type=service --no-pager",
      ],
      ["系统启动耗时", "Boot timing", "systemd-analyze time"],
      [
        "最近 50 条系统警告",
        "Latest 50 warnings or errors",
        "journalctl -p warning -n 50 --no-pager",
      ],
      [
        "本次启动的内核日志",
        "Kernel log since boot",
        "journalctl -k -b -n 50 --no-pager",
      ],
      ["日志磁盘占用", "Journal disk usage", "journalctl --disk-usage"],
    ],
  },
  {
    zh: "Docker",
    en: "Docker",
    rows: [
      [
        "容器状态",
        "Container status",
        "docker ps -a --format 'table {{.Names}}\\t{{.Status}}'",
      ],
      [
        "容器资源快照",
        "Container resource snapshot",
        "docker stats --no-stream",
      ],
      ["镜像与卷空间占用", "Image and volume usage", "docker system df"],
      ["Compose 项目状态", "Compose project status", "docker compose ps"],
    ],
  },
  {
    zh: "文件",
    en: "Files",
    rows: [
      ["当前工作目录", "Current working directory", "pwd"],
      ["文件大小与修改时间", "File sizes and timestamps", "ls -lah"],
      ["最近修改的文件", "Recently modified files", "ls -lt | head -n 20"],
    ],
  },
  {
    zh: "Git",
    en: "Git",
    rows: [
      ["分支与工作区状态", "Branch and working tree", "git status -sb"],
      ["最近 10 次提交", "Last 10 commits", "git --no-pager log -10 --oneline"],
      [
        "未暂存改动统计",
        "Unstaged change summary",
        "git --no-pager diff --stat",
      ],
    ],
  },
];

export function commandCatalog(locale: Locale): CommandItem[] {
  const zh = locale === "zh-CN";
  return groups.flatMap((group) =>
    group.rows.map(([cn, en, command]) => ({
      id: `builtin:${command}`,
      category: zh ? group.zh : group.en,
      name: zh ? cn : en,
      command,
      description: "",
      autoEnter: false,
    })),
  );
}

export function filterCommands(
  items: CommandItem[],
  query: string,
  category: string,
) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  return items.filter((s) => {
    if (category && s.category !== category) return false;
    const text = [s.name, s.command, s.category, s.description]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
