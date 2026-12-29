// 独立生成 Termvale 60 秒品牌宣传片；只使用产品截图、品牌矢量图与原创合成声音。
import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "output");
const frameRate = 30;
const width = 1920;
const height = 1080;
const sampleRate = 48000;
const durationSeconds = 60;
const totalFrames = durationSeconds * frameRate;
const transitionFrames = 18;
const clipFrames = [235, 240, 244, 250, 247, 243, 238, 229];
const accents = ["#9894ff", "#a89aff", "#7ca8ff", "#a58dff", "#6eebbd", "#77dbff", "#a6b7ff", "#9894ff"];
const backgrounds = ["#090a11", "#090d14", "#090b12", "#0b0a12", "#080d11", "#090c13", "#080d14", "#090a11"];

const escapeXml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function font(text, x, y, size, fill, weight = 400, extras = "") {
  return `<text x="${x}" y="${y}" fill="${fill}" font-family="Microsoft YaHei, Noto Sans CJK SC, Segoe UI, sans-serif" font-size="${size}" font-weight="${weight}" ${extras}>${escapeXml(text)}</text>`;
}

function mark(url, x, y, size, opacity = 1) {
  return `<image x="${x}" y="${y}" width="${size}" height="${size}" opacity="${opacity}" href="${url}"/>`;
}

const chapters = [
  {
    heading: ["一处，", "掌控所有连接。"],
    kicker: "A CALMER WAY TO MANAGE SERVERS",
    subline: "SSH 终端　·　SFTP 文件管理　·　实时服务器监控",
  },
  {
    screenshot: "docs/images/desktop-hosts-dark.png",
    heading: ["把分散的主机，", "收进一处。"],
    kicker: "YOUR SERVERS, FINALLY IN ORDER",
    subline: "跨云主机　·　快速连接　·　配置迁移",
    detail: "让每一次连接，都从容而有序。",
  },
  {
    screenshot: "docs/images/desktop-terminal.png",
    heading: ["连接之后，", "即刻进入现场。"],
    kicker: "A BEAUTIFULLY FOCUSED SSH WORKSPACE",
    subline: "多标签　·　灵活分屏　·　会话广播",
    detail: "熟悉的工作流，恰到好处的秩序。",
  },
  {
    screenshot: "docs/images/desktop-sftp.png",
    heading: ["本地与远端，", "文件自在往返。"],
    kicker: "FILES, IN THEIR RIGHT PLACE",
    subline: "SFTP 双栏管理　·　拖放传输　·　在线编辑",
    detail: "传输、整理与编辑，都在眼前。",
  },
  {
    screenshot: "docs/images/desktop-monitor.png",
    heading: ["服务器状态，", "清晰呈现。"],
    kicker: "YOUR INFRASTRUCTURE, IN FULL VIEW",
    subline: "CPU　·　内存　·　网络　·　存储　·　服务",
    detail: "直接连接，即时了解运行状态。",
  },
  {
    screenshot: "docs/images/desktop-appearance-icons.png",
    heading: ["让工作台，", "有你的样子。"],
    kicker: "MAKE THE WORKSPACE YOURS",
    subline: "桌面主题　·　终端配色　·　字体选择",
    detail: "细节，也由你作主。",
  },
  {
    screenshot: "docs/images/mobile-terminal.png",
    heading: ["整张工作台，", "随时在手边。"],
    kicker: "YOUR WORKSPACE GOES WITH YOU",
    subline: "桌面 Windows　·　移动 Android",
    detail: "从桌面到移动端，工作始终连贯。",
    mobile: true,
  },
  {
    heading: ["服务器工作，", "尽在掌握。"],
    kicker: "TERMVALE",
    subline: "SSH　·　SFTP　·　SYSTEM MONITOR",
    detail: "为每一台服务器，留出从容空间。",
    closing: true,
  },
];

function textLines(lines, x, firstY, size = 54) {
  return lines
    .map(
      (line, index) =>
        font(line, x, firstY + index * 80, size, "#f5f6fb", 630, 'letter-spacing="0.2"'),
    )
    .join("");
}

function background(index, scene) {
  const accent = accents[index];
  const dark = backgrounds[index];
  const glowX = scene.closing ? "50%" : index % 2 ? "73%" : "77%";
  const gradient = scene.closing
    ? `<radialGradient id="wash" cx="50%" cy="43%" r="64%"><stop stop-color="${accent}" stop-opacity=".16"/><stop offset="1" stop-color="${dark}" stop-opacity="0"/></radialGradient>`
    : `<radialGradient id="wash" cx="${glowX}" cy="51%" r="67%"><stop stop-color="${accent}" stop-opacity=".16"/><stop offset="1" stop-color="${dark}" stop-opacity="0"/></radialGradient>`;
  let paths = "";
  for (let line = 0; line < 8; line++) {
    const y = 340 + line * 77;
    const shift = line % 2 === 0 ? 1 : -1;
    paths += `<path d="M 730 ${y} C 1040 ${y - shift * 105}, 1250 ${y + shift * 84}, 1510 ${y - 11} S 1760 ${y - shift * 95}, 1990 ${y - shift * 24}" fill="none" stroke="${accent}" stroke-opacity=".095" stroke-width="1"/>`;
  }
  let specks = "";
  for (let dot = 0; dot < 23; dot++) {
    const x = 650 + ((dot * 197 + index * 61) % 1240);
    const y = 145 + ((dot * 127 + index * 47) % 798);
    const radius = dot % 5 === 0 ? 1.6 : 0.9;
    specks += `<circle cx="${x}" cy="${y}" r="${radius}" fill="${accent}" opacity="${dot % 3 === 0 ? ".28" : ".13"}"/>`;
  }
  return {
    definitions: gradient,
    artwork: `<rect width="1920" height="1080" fill="${dark}"/><rect width="1920" height="1080" fill="url(#wash)"/><g>${paths}${specks}</g>`,
  };
}

function interfacePanel(imageUrl) {
  return `<rect x="620" y="264" width="1248" height="780" rx="19" fill="#10131b" stroke="#ffffff" stroke-opacity=".2" stroke-width="1.5"/>
    <g clip-path="url(#screenClip)"><image x="634" y="278" width="1220" height="762" href="${imageUrl}" preserveAspectRatio="xMidYMid meet"/></g>
    <path d="M 645 1040 H 1844" stroke="#ffffff" stroke-opacity=".17" stroke-width="1"/>
    <circle cx="1244" cy="1040" r="2" fill="#aaaaff" fill-opacity=".7"/>`;
}

function phonePanel(imageUrl) {
  return `<ellipse cx="1380" cy="1005" rx="360" ry="33" fill="#000000" opacity=".43" filter="url(#blurShadow)"/>
    <rect x="979" y="115" width="420" height="895" rx="63" fill="#101217" stroke="#8891a7" stroke-opacity=".48" stroke-width="2"/>
    <rect x="990" y="126" width="398" height="873" rx="53" fill="#05070c"/>
    <g clip-path="url(#phoneClip)"><image x="1001" y="139" width="376" height="847" href="${imageUrl}" preserveAspectRatio="xMidYMid meet"/></g>
    <rect x="1119" y="142" width="139" height="24" rx="12" fill="#08090d" opacity=".93"/>`;
}

function sceneSvg(index, scene, markUrl, screenshotUrl) {
  const accent = accents[index];
  const backdrop = background(index, scene);
  const headingX = scene.closing ? 505 : 130;
  const headingY = scene.closing ? 448 : 432;
  const chapter = scene.closing ? "BUILT FOR YOUR WORKFLOW" : scene.kicker;
  const image = index === 0
    ? ""
    : scene.closing
      ? mark(markUrl, 894, 184, 132)
      : scene.mobile
        ? phonePanel(screenshotUrl)
        : interfacePanel(screenshotUrl);

  const sideCopy = scene.closing
    ? `<g text-anchor="middle">
         ${font("TERMVALE  /  REMOTE WORKSPACE", 960, 348, 14, accent, 600, 'letter-spacing="4"')}
         ${textLines(scene.heading, 960, headingY, 58)}
         ${font(scene.subline, 960, 625, 19, "#a4a9bb", 450, 'letter-spacing="2"')}
         <rect x="864" y="682" width="192" height="1" fill="${accent}" opacity=".62"/>
         ${font(scene.detail, 960, 727, 19, "#c2c5d1", 400)}
       </g>`
    : index === 0
      ? `<g>
           ${mark(markUrl, 130, 254, 65)}
           ${font("Termvale", 216, 304, 47, "#f5f6fb", 620, 'letter-spacing="-.8"')}
           ${font("REMOTE WORKSPACE", 130, 377, 14, accent, 570, 'letter-spacing="4"')}
           ${textLines(scene.heading, 130, 476, 62)}
           ${font(scene.subline, 134, 671, 16, "#a3a8b9", 450, 'letter-spacing=".5"')}
           <rect x="133" y="718" width="43" height="2" rx="1" fill="${accent}"/>
           ${font("DESIGNED FOR HOW YOU WORK.", 133, 758, 12, "#747c90", 520, 'letter-spacing="2.4"')}
         </g>`
      : `<g>
           <rect x="131" y="357" width="30" height="1.5" rx="1" fill="${accent}"/>
           ${font(chapter, 131, 329, 12, accent, 560, 'letter-spacing="1.6"')}
           ${textLines(scene.heading, headingX, headingY, scene.mobile ? 51 : 52)}
           ${font(scene.subline, 133, 610, 16, "#c4c7d2", 480)}
           <circle cx="139" cy="665" r="3" fill="${accent}"/>
           ${font(scene.detail, 154, 670, 14, "#858ca0", 410)}
         </g>`;

  let footerProgress = `<path d="M 132 1000 H 1788" stroke="#ffffff" stroke-opacity=".12" stroke-width="1"/><path d="M 132 1000 H ${132 + (1648 * (index + 1)) / chapters.length}" stroke="${accent}" stroke-opacity=".76" stroke-width="1.5"/>`;
  const smallMark = scene.closing || index === 0 ? "" : mark(markUrl, 1740, 75, 36, 0.62);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
    <defs>
      ${backdrop.definitions}
      <clipPath id="screenClip"><rect x="634" y="278" width="1220" height="762" rx="10"/></clipPath>
      <clipPath id="phoneClip"><rect x="1001" y="139" width="376" height="847" rx="40"/></clipPath>
      <filter id="blurShadow" x="-40%" y="-100%" width="180%" height="300%"><feGaussianBlur stdDeviation="23"/></filter>
      <linearGradient id="copyFade" x1="0" x2="1"><stop stop-color="#090a11" stop-opacity=".97"/><stop offset=".64" stop-color="#090a11" stop-opacity=".92"/><stop offset="1" stop-color="#090a11" stop-opacity="0"/></linearGradient>
    </defs>
    ${backdrop.artwork}
    ${image}
    ${index !== 0 && !scene.closing ? `<rect width="890" height="1080" fill="url(#copyFade)"/>` : ""}
    ${!scene.closing ? `<g>${font("TERMVALE", 131, 91, 13, "#eceef6", 620, 'letter-spacing="2.2"')}${font("PRODUCT FILM", 230, 91, 11, "#747c90", 460, 'letter-spacing="1.7"')}</g>` : ""}
    ${smallMark}
    ${sideCopy}
    ${footerProgress}
    <g>${font(`${String(index + 1).padStart(2, "0")}  /  ${String(chapters.length).padStart(2, "0")}`, 1744, 1032, 11, "#868c9f", 520, 'letter-spacing="1.5"')}</g>
    </svg>`;
}

const waveSize = 4096;
const waveMask = waveSize - 1;
const wave = new Float64Array(waveSize);
for (let i = 0; i < waveSize; i++) {
  wave[i] = Math.sin((2 * Math.PI * i) / waveSize);
}

function renderScore() {
  const wavDuration = totalFrames / frameRate;
  const samples = wavDuration * sampleRate;
  const chords = [
    [50, 57, 60, 64],
    [46, 53, 57, 60],
    [41, 48, 52, 55],
    [48, 55, 59, 64],
    [45, 52, 55, 60],
    [41, 48, 52, 57],
    [46, 53, 57, 62],
    [48, 55, 59, 64],
  ];
  const chordSeconds = wavDuration / chords.length;
  const chordHarmonics = [1, 0.2, 0.052];
  const toneLevels = [0.063, 0.039, 0.029, 0.022];
  const phases = new Float64Array(chords.length * 4 * 3 * 2);
  const transitionStarts = [];
  let transitionFramesSoFar = clipFrames[0];
  for (let cue = 1; cue < clipFrames.length; cue++) {
    transitionFramesSoFar -= transitionFrames;
    transitionStarts.push(transitionFramesSoFar / frameRate);
    transitionFramesSoFar += clipFrames[cue];
  }
  const interactionTimes = [
    transitionStarts[0] + 0.87,
    transitionStarts[2] + 1.04,
    transitionStarts[3] + 1.13,
  ];
  let bassPhase = 0;
  let pulsePhase = 0;
  let randomSeed = 0x54ec2a17;
  let filteredNoise = 0;
  const buffer = Buffer.alloc(44 + samples * 6);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 6, 28);
  buffer.writeUInt16LE(6, 32);
  buffer.writeUInt16LE(24, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples * 6, 40);

  function softSine(index) {
    const whole = Math.floor(index);
    const wrapped = whole & waveMask;
    const mix = index - whole;
    return wave[wrapped] + (wave[(wrapped + 1) & waveMask] - wave[wrapped]) * mix;
  }

  for (let frame = 0; frame < samples; frame++) {
    const time = frame / sampleRate;
    const position = time / chordSeconds;
    const chordIndex = Math.min(chords.length - 1, Math.floor(position));
    const nextChord = Math.min(chords.length - 1, chordIndex + 1);
    const fraction = position - chordIndex;
    const blendProgress = Math.max(0, Math.min(1, (fraction - 0.66) / 0.34));
    const blend = 0.5 - 0.5 * Math.cos(Math.PI * blendProgress);
    let left = 0;
    let right = 0;

    for (let tone = 0; tone < 4; tone++) {
      const from = 440 * 2 ** ((chords[chordIndex][tone] - 69) / 12);
      const to = 440 * 2 ** ((chords[nextChord][tone] - 69) / 12);
      const frequency = from + (to - from) * blend;
      let leftVoice = 0;
      let rightVoice = 0;
      for (let harmonic = 0; harmonic < chordHarmonics.length; harmonic++) {
        const base = ((chordIndex * 4 + tone) * 3 + harmonic) * 2;
        const multiplier = harmonic + 1;
        const increment = (frequency * multiplier * waveSize) / sampleRate;
        const detune = increment * 0.00115;
        let leftPosition = phases[base] + increment - detune;
        let rightPosition = phases[base + 1] + increment + detune;
        const harmonicGain = toneLevels[tone] * chordHarmonics[harmonic];
        leftVoice += softSine(leftPosition) * harmonicGain;
        rightVoice += softSine(rightPosition) * harmonicGain;
        phases[base] = leftPosition % waveSize;
        phases[base + 1] = rightPosition % waveSize;
      }
      const voiceBreathe = 0.94 + 0.06 * Math.sin(time * 0.61 + tone * 1.1);
      left += leftVoice * voiceBreathe;
      right += rightVoice * voiceBreathe;
    }

    bassPhase += (55.0 + 1.15 * Math.sin(time * 0.38)) * waveSize / sampleRate;
    pulsePhase += (43.7 + 0.55 * Math.sin(time * 0.34)) * waveSize / sampleRate;
    const slowBreath = 0.79 + 0.21 * (0.5 + 0.5 * Math.sin(time * 0.49));
    const pulse = 0.017 * softSine(pulsePhase);
    left += (0.033 * softSine(bassPhase) + pulse) * slowBreath;
    right += (0.033 * softSine(bassPhase + 1.85) + pulse) * slowBreath;

    randomSeed ^= randomSeed << 13;
    randomSeed ^= randomSeed >>> 17;
    randomSeed ^= randomSeed << 5;
    const airNoise = (randomSeed >>> 0) / 2147483648 - 1;
    filteredNoise += (airNoise - filteredNoise) * 0.014;
    const air = filteredNoise * (0.002 + 0.0015 * slowBreath);
    left += air;
    right -= air * 0.72;

    for (let cue = 0; cue < 7; cue++) {
      const cuePosition = time - transitionStarts[cue];
      if (cuePosition >= 0 && cuePosition < 0.43) {
        const progress = cuePosition / 0.43;
        const swell = Math.sin(Math.PI * progress) ** 1.65 * (1 - 0.28 * progress);
        randomSeed ^= randomSeed << 13;
        randomSeed ^= randomSeed >>> 17;
        randomSeed ^= randomSeed << 5;
        const sweep = (randomSeed >>> 0) / 2147483648 - 1;
        filteredNoise += (sweep - filteredNoise) * 0.075;
        const directionalAir = filteredNoise * swell * 0.021;
        left += directionalAir * (cue % 2 ? 0.67 : 1);
        right += directionalAir * (cue % 2 ? 1 : 0.67);
      }
    }

    // 三处真实操作节点配以克制的低频触感，没有高亮铃声或数字提示音。
    for (let cue = 0; cue < interactionTimes.length; cue++) {
      const position = time - interactionTimes[cue];
      if (position >= 0 && position < 0.09) {
        const envelope = Math.exp(-position * 74);
        const fundamental = softSine(position * 84 * waveSize / sampleRate);
        const body = softSine(position * 119 * waveSize / sampleRate);
        const click = envelope * (fundamental * 0.044 + body * 0.012);
        left += click * 0.82;
        right += click;
      }
    }

    const fadeIn = Math.min(1, time / 1.7);
    const fadeOut = Math.min(1, (wavDuration - time) / 2.8);
    const gain = Math.min(fadeIn, fadeOut) * 0.87;
    const offset = 44 + frame * 6;
    buffer.writeIntLE(Math.round(Math.max(-0.94, Math.min(0.94, left * gain)) * 8388607), offset, 3);
    buffer.writeIntLE(Math.round(Math.max(-0.94, Math.min(0.94, right * gain)) * 8388607), offset + 3, 3);
  }
  return buffer;
}

async function run(program, args, label) {
  process.stdout.write(`\n${label}\n`);
  await new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd: root, windowsHide: true, stdio: "inherit" });
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`${label}：视频编码器退出码 ${code}`)),
    );
  });
}

async function resolveEncoder() {
  if (process.env.FFMPEG_PATH) {
    await access(process.env.FFMPEG_PATH);
    return process.env.FFMPEG_PATH;
  }
  const candidates = [
    path.join(process.env.LOCALAPPDATA || "", "Temp", "termvale-showcase-video-tools", "node_modules", "ffmpeg-static", "ffmpeg.exe"),
    path.join(process.env.TEMP || "", "termvale-showcase-video-tools", "node_modules", "ffmpeg-static", "ffmpeg.exe"),
  ];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {}
  }
  throw new Error("未找到 FFmpeg。请先运行：npm install --prefix \"$env:TEMP/termvale-showcase-video-tools\" --no-package-lock --no-save ffmpeg-static");
}

async function main() {
  const ffmpeg = await resolveEncoder();
  const outMp4 = path.join(output, "Termvale-Product-Film.mp4");
  const outWebm = path.join(output, "Termvale-Product-Film.webm");
  const poster = path.join(output, "Termvale-Product-Film-Poster.png");
  const work = await mkdtemp(path.join(tmpdir(), "termvale-product-film-"));
  const markUrl = `data:image/svg+xml;base64,${(await readFile(path.join(root, "public", "brand", "mark.svg"))).toString("base64")}`;
  const screenshotUrls = new Map();

  try {
    await mkdir(output, { recursive: true });
    for (const chapter of chapters) {
      if (chapter.screenshot && !screenshotUrls.has(chapter.screenshot)) {
        const file = path.join(root, chapter.screenshot);
        screenshotUrls.set(chapter.screenshot, `data:image/png;base64,${(await readFile(file)).toString("base64")}`);
      }
    }

    for (let index = 0; index < chapters.length; index++) {
      const imageUrl = chapters[index].screenshot
        ? screenshotUrls.get(chapters[index].screenshot)
        : "";
      const svg = sceneSvg(index, chapters[index], markUrl, imageUrl);
      const png = new Resvg(svg, {
        fitTo: { mode: "original" },
        font: {
          loadSystemFonts: true,
          defaultFontFamily: "Microsoft YaHei",
          sansSerifFamily: "Microsoft YaHei",
        },
      }).render().asPng();
      await writeFile(path.join(work, `scene-${index}.png`), png);
      if (index === 0) {
        await writeFile(poster, png);
      }
      process.stdout.write(`场景 ${String(index + 1).padStart(2, "0")}/${chapters.length} 已完成：${chapters[index].kicker}\n`);
    }

    const scorePath = path.join(work, "original-cinematic-score.wav");
    await writeFile(scorePath, renderScore());
    process.stdout.write("原创氛围配乐及克制的场景过渡音效已完成。\n");

    const ffmpegInputs = [];
    for (let index = 0; index < chapters.length; index++) {
      ffmpegInputs.push("-loop", "1", "-framerate", String(frameRate), "-i", path.join(work, `scene-${index}.png`));
    }
    ffmpegInputs.push("-i", scorePath);

    const filters = [];
    for (let index = 0; index < chapters.length; index++) {
      filters.push(
        `[${index}:v]zoompan=z='1+0.024*on/${clipFrames[index]}'` +
          `:x='(iw-iw/zoom)/2-8+16*on/${clipFrames[index]}'` +
          `:y='(ih-ih/zoom)/2+5*on/${clipFrames[index]}'` +
          `:d=1:s=${width}x${height}:fps=${frameRate},` +
          `trim=end_frame=${clipFrames[index]},setpts=PTS-STARTPTS,` +
          `setsar=1,format=yuv420p,settb=AVTB[v${index}]`,
      );
    }

    let accumulatedFrames = clipFrames[0];
    let currentLabel = "v0";
    for (let index = 1; index < chapters.length; index++) {
      const nextLabel = `xf${index}`;
      const offset = (accumulatedFrames - transitionFrames) / frameRate;
      filters.push(
        `[${currentLabel}][v${index}]xfade=transition=fade:` +
          `duration=${transitionFrames / frameRate}:offset=${offset.toFixed(6)}[${nextLabel}]`,
      );
      accumulatedFrames += clipFrames[index] - transitionFrames;
      currentLabel = nextLabel;
    }
    filters.push(
      `[${currentLabel}]fade=t=in:st=0:d=0.65,` +
        `fade=t=out:st=${(durationSeconds - 1.3).toFixed(1)}:d=1.3,format=yuv420p[vout]`,
    );
    filters.push(
      `[${chapters.length}:a]afade=t=in:st=0:d=1.7,` +
        `afade=t=out:st=${(durationSeconds - 2.8).toFixed(1)}:d=2.8,` +
        `loudnorm=I=-16:TP=-1.2:LRA=9[aout]`,
    );

    if (accumulatedFrames !== totalFrames) {
      throw new Error(`分镜时长校验失败：${accumulatedFrames} 帧，而预期为 ${totalFrames} 帧。`);
    }

    await run(
      ffmpeg,
      [
        "-hide_banner", "-nostdin", "-loglevel", "warning", "-y",
        ...ffmpegInputs,
        "-filter_complex", filters.join(";"),
        "-map", "[vout]", "-map", "[aout]",
        "-frames:v", String(totalFrames),
        "-c:v", "libx264", "-preset", "slow", "-crf", "16",
        "-profile:v", "high", "-level:v", "4.1",
        "-pix_fmt", "yuv420p", "-r", String(frameRate),
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
        "-c:a", "aac", "-b:a", "256k", "-ar", String(sampleRate), "-ac", "2",
        "-metadata", "title=Termvale — 品牌宣传片",
        "-metadata", "comment=原创中文分镜、画面动画及原创合成配乐；基于产品截图独立制作",
        "-movflags", "+faststart", "-t", String(durationSeconds), outMp4,
      ],
      `正在渲染全新 ${durationSeconds} 秒、1080p 中文宣传片。`,
    );

    await run(
      ffmpeg,
      [
        "-hide_banner", "-nostdin", "-loglevel", "warning", "-y",
        "-i", outMp4, "-map", "0:v:0", "-map", "0:a:0",
        "-c:v", "libvpx-vp9", "-deadline", "good", "-cpu-used", "3",
        "-crf", "31", "-b:v", "0",
        "-c:a", "libopus", "-b:a", "160k", "-ar", String(sampleRate),
        "-t", String(durationSeconds), outWebm,
      ],
      "正在生成网页与跨平台通用的 1080p WebM 版本。",
    );

    process.stdout.write("\n成片文件：\n");
    for (const file of [outMp4, outWebm, poster]) {
      const data = await readFile(file);
      process.stdout.write(`  ${path.relative(root, file)}  ${(data.byteLength / 1024 / 1024).toFixed(1)} MB\n`);
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`\n制作失败：${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
