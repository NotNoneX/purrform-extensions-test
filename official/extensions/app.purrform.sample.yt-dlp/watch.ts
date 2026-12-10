import { mkdirSync } from "node:fs"
import { environment } from "@purrform/api"
import { join } from "node:path"

/**
 * 在自己的会话里启动监视器，这样下载会活过这次调用和 Purrform 本身。
 * 启动器自己失败时为 `false`。
 */
export async function spawnWatcher(
  context: PurrformContext,
  bin: string,
  id: string,
  url: string,
  audio: boolean,
  flags: string,
  cookie = "",
): Promise<boolean> {
  const z = context.locale.startsWith("zh")
  const root = join(environment.dataDirectory, "jobs")
  const dir = join(root, id)
  mkdirSync(dir, { recursive: true })
  const script = join(root, "watch.sh")
  await Bun.write(script, WATCH)
  await Bun.$`chmod 700 ${script}`.quiet()
  const proc = Bun.spawn(
    ["/bin/bash", "-c", DETACH, script, dir, bin, url, audio ? "1" : "0", flags,
      z ? "视频已下载" : "Download finished",
      z ? "下载没有完成" : "Download failed",
      z ? "yt-dlp 退出码" : "yt-dlp exited with",
      z ? "文件已存在" : "Already in Downloads", cookie],
    { stdin: "ignore", stdout: "ignore", stderr: "ignore" },
  )
  if ((await proc.exited) !== 0) return false
  return true
}

/** 分离启动监视器并立即返回。 */
const DETACH = `nohup "$0" "$@" >/dev/null 2>&1 & exit 0`

/**
 * `$1` 任务文件夹，`$2` yt-dlp，`$3` url，`$4` audio，`$5` 额外参数，
 * `$6` 完成标题，`$7` 失败标题，`$8` 失败前缀，`$9` 已存在文案，
 * `$10` cookies.txt 路径（或空）。
 *
 * yt-dlp 写入 FIFO，这样它仍是这个脚本的直接子进程——暂停和取消
 * 发信号给下载本身，而不是包着它的 shell。`--newline` 让每次进度更新
 * 成为一行，读取器可以把最后一行留在 `progress` 里给界面用；
 * 读取器也会为失败保留完整日志。
 */
const WATCH = `#!/bin/bash
dir=$1; bin=$2; url=$3; audio=$4; flags=$5; cookie=\${10}
mkdir -p "$dir/dl"
rm -f "$dir/percent" "$dir/size" "$dir/speed" "$dir/eta" "$dir/exit" \
      "$dir/path" "$dir/cancelled" "$dir/progress" "$dir/skipped" "$dir/error" "$dir/stage"
args=(--no-playlist --no-warnings --newline --progress
  --print-to-file "before_dl:%(filesize_approx)s" "$dir/total"
  --print-to-file "after_move:%(filepath)s" "$dir/result"
  --print "post_process:MARKER%(__real_download)s"
  -o "$dir/dl/%(title)s [%(id)s].%(ext)s")
if [ "$audio" = 1 ]; then args+=(-x --audio-format m4a); fi
if [ -n "$flags" ]; then read -r -a extra <<< "$flags"; args+=("\${extra[@]}"); fi
# 单独作为一个参数，这样带空格的路径能在上面的分词中保留。
if [ -n "$cookie" ]; then args+=(--cookies "$cookie"); fi
fifo="$dir/pipe"
rm -f "$fifo"
if ! mkfifo "$fifo"; then
  printf 'failed' >"$dir/state"
  printf 'could not create the pipe' >"$dir/error"
  exit 0
fi
"$bin" "\${args[@]}" "$url" >"$fifo" 2>&1 &
pid=$!
printf '%s' "$pid" >"$dir/pid"
printf 'active' >"$dir/state"
(
  lines=0
  while IFS= read -r line; do
    printf '%s\\n' "$line" >>"$dir/log"
    # 否则很长的下载会让日志无限增长，而失败文本反正是从尾部读的。
    if [ "$lines" -ge 200 ]; then
      if [ "$(/usr/bin/stat -f %z "$dir/log" 2>/dev/null || echo 0)" -gt 262144 ]; then
        tail -c 204800 "$dir/log" >"$dir/log.cut" 2>/dev/null && mv -f "$dir/log.cut" "$dir/log"
      fi
      lines=0
    fi
    lines=$((lines + 1))
    case "$line" in
      *"[download]"*%*) printf '%s' "$line" >"$dir/progress";;
      # 传输已经结束；这些是人们容易误认为卡住的部分。
      *"[ExtractAudio]"*) printf 'audio' >"$dir/stage";;
      *"[Merger]"*) printf 'merging' >"$dir/stage";;
      *"[VideoConvertor]"*) printf 'converting' >"$dir/stage";;
      *"[Fixup"*) printf 'fixing' >"$dir/stage";;
      *"[Metadata]"*) printf 'metadata' >"$dir/stage";;
    esac
  done <"$fifo" ) &
reader=$!
total=0; prev=0; prevt=$(date +%s)
while kill -0 "$pid" 2>/dev/null; do
  size=0
  for part in "$dir/dl/"*.part; do
    [ -f "$part" ] && size=$((size + $(/usr/bin/stat -f %z "$part")))
  done
  if [ "$total" -eq 0 ] && [ -f "$dir/total" ]; then
    total=$(tr -dc '0-9' <"$dir/total")
    [ -z "$total" ] && total=0
  fi
  printf '%s' "$size" >"$dir/size"
  if [ "$total" -gt 0 ]; then
    pct=$((size * 100 / total))
    [ "$pct" -gt 99 ] && pct=99
    printf '%s' "$pct" >"$dir/percent"
  fi
  now=$(date +%s); dt=$((now - prevt))
  if [ "$dt" -gt 0 ]; then
    rate=$(((size - prev) / dt))
    [ "$rate" -lt 0 ] && rate=0
    printf '%s' "$rate" >"$dir/speed"
    if [ "$rate" -gt 0 ] && [ "$total" -gt "$size" ]; then
      printf '%s' "$(((total - size) / rate))" >"$dir/eta"
    fi
    prev=$size; prevt=$now
  fi
  sleep 1
done
wait "$pid"
code=$?
# 读取器可能还在等一个继承了 stdout 的孙进程（ffmpeg 会这样）。
# 给它一点时间然后放掉：日志已经写好了。
for _ in 1 2 3 4 5 6 7 8 9 10; do
  kill -0 "$reader" 2>/dev/null || break
  sleep 0.2
done
kill "$reader" 2>/dev/null
rm -f "$fifo"
printf '%s' "$code" >"$dir/exit"
# 已完成的下载优先：同一秒到达的取消不能扔掉完整文件。
if [ "$code" -eq 0 ]; then
  # 退出码 0 且 __real_download 为 False，表示文件已经在那里。
  if grep -q 'MARKERFalse' "$dir/log" 2>/dev/null; then printf '1' >"$dir/skipped"; fi
  src=$(tail -n 1 "$dir/result" 2>/dev/null)
  if [ -z "$src" ]; then
    src=$(ls -1t "$dir/dl" 2>/dev/null | grep -v '\\.part$' | head -n 1)
    [ -n "$src" ] && src="$dir/dl/$src"
  fi
  name=\${src##*/}
  mkdir -p "$HOME/Downloads"
  # 绝不覆盖用户已有的文件：标题相同，视频不同。
  dest="$HOME/Downloads/$name"
  if [ -n "$name" ] && [ -e "$dest" ]; then
    base=\$name
    ext=""
    case "$name" in
      *.*) ext=".\${name##*.}"; base=\${name%.*};;
    esac
    n=2
    while [ -e "$HOME/Downloads/$base ($n)$ext" ]; do n=$((n + 1)); done
    dest="$HOME/Downloads/$base ($n)$ext"
  fi
  if [ -n "$name" ] && mv -n "$src" "$dest" 2>/dev/null; then
    printf '%s' "$dest" >"$dir/path"
    printf 'done' >"$dir/state"
    rm -f "$dir/progress"
    /usr/bin/osascript -e 'on run argv' -e 'display notification (item 2 of argv) with title (item 1 of argv)' -e 'end run' "$6" "$name" >/dev/null 2>&1
    rm -rf "$dir/dl" "$dir/log"
    rm -f "$dir/stage"
    exit 0
  fi
  # 没有可移动的东西，且 yt-dlp 跳过了传输：文件已经在那里。
  if [ -f "$dir/skipped" ]; then
    printf 'done' >"$dir/state"
    rm -rf "$dir/dl" "$dir/log" "$dir/progress"
    rm -f "$dir/stage"
    /usr/bin/osascript -e 'on run argv' -e 'display notification (item 2 of argv) with title (item 1 of argv)' -e 'end run' "$6" "$9" >/dev/null 2>&1
    exit 0
  fi
fi
if [ -f "$dir/cancelled" ]; then
  printf 'cancelled' >"$dir/state"
  rm -rf "$dir/dl" "$dir/log" "$dir/progress"
  rm -f "$dir/stage"
  exit 0
fi
printf 'failed' >"$dir/state"
rm -f "$dir/progress" "$dir/stage"
tr -d '\\r' <"$dir/log" 2>/dev/null | grep -v '^\\[download\\]' | grep -v '^$' | tail -n 3 >"$dir/error"
/usr/bin/osascript -e 'on run argv' -e 'display notification (item 2 of argv) with title (item 1 of argv)' -e 'end run' "$7" "$8 $code" >/dev/null 2>&1
exit 0
`
