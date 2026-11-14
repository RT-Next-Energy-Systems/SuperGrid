#!/usr/bin/env bash
# update.sh 的情境測試：用假的 docker 與 curl，不碰真實的容器。執行：bash scripts/pi/update.test.sh
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
mkdir -p "$W/repo/scripts/pi" "$W/bin" "$W/st"
cp "$HERE/update.sh" "$W/repo/scripts/pi/update.sh"
: >"$W/repo/compose.prod.yml"
: >"$W/repo/.env"

# 假 docker：狀態都放在 $ST 底下的檔案。
cat >"$W/bin/docker" <<'EOF'
#!/usr/bin/env bash
ST=$FAKE_STATE
a="$*"
case "$a" in
  *"compose"*"pull api"*) [ -f $ST/pullfail ] && { echo "pull error"; exit 1; }; echo "pulled"; exit 0 ;;
  *"compose"*"ps -q api"*) echo cid; exit 0 ;;
  *"compose"*"exec -T backup"*) [ -f $ST/backupfail ] && exit 1; exit 0 ;;
  *"compose"*"up -d api worker"*) echo "up ${SUPERGRID_IMAGE:-}" >>$ST/ups; if [ "${SUPERGRID_IMAGE:-}" = supergrid-rollback:prev ]; then cp $ST/prev $ST/running; else cp $ST/new $ST/running; fi; exit 0 ;;
  "inspect -f {{.Image}} cid") cat $ST/running; exit 0 ;;
  inspect*Health*) if [ "$(cat $ST/running)" = "$(cat $ST/new)" ] && [ -f $ST/unhealthy ]; then echo unhealthy; else echo healthy; fi; exit 0 ;;
  "image inspect "*) cat $ST/new; exit 0 ;;
  tag*) cp $ST/running $ST/prev; exit 0 ;;
  "image prune"*) exit 0 ;;
esac
exit 0
EOF
cat >"$W/bin/curl" <<'EOF'
#!/usr/bin/env bash
echo x >>"$FAKE_STATE/notifications"
EOF
cat >"$W/bin/flock" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
chmod +x "$W/bin/"*

export PATH="$W/bin:$PATH" FAKE_STATE="$W/st" WAIT_SECONDS=1 NOTIFY_WEBHOOK_URL=http://hook SUPERGRID_IMAGE=img:stable
ST=$W/st
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then pass=$((pass + 1)); echo "PASS $1"; else fail=$((fail + 1)); echo "FAIL $1 (期望 $3，實際 $2)"; fi; }
run() { bash "$W/repo/scripts/pi/update.sh" >"$W/out" 2>&1; echo $?; }
notes() { wc -l <"$ST/notifications" 2>/dev/null | tr -d ' ' || echo 0; }
reset() { rm -f "$ST"/* "$W/repo/.update.state."* "$W/repo/update.log"; echo sha256:old >"$ST/running"; echo sha256:old >"$ST/new"; }
ups() { [ -f "$ST/ups" ] && wc -l <"$ST/ups" | tr -d ' ' || echo 0; }

reset
check "沒有新版本：結束碼 0" "$(run)" 0
check "沒有新版本：不重啟" "$(ups)" 0
check "沒有新版本：不寫 update.log" "$([ -s "$W/repo/update.log" ] && echo wrote || echo clean)" clean

reset; echo sha256:new >"$ST/new"
check "有新版本：結束碼 0" "$(run)" 0
check "有新版本：重啟一次" "$(ups)" 1
check "有新版本：通知一次" "$(notes)" 1
check "有新版本：執行後是最新" "$(run)" 0
check "有新版本：第二次不再重啟" "$(ups)" 1

reset; touch "$ST/pullfail"
check "拉不到映像：結束碼 1" "$(run)" 1
run >/dev/null; run >/dev/null
check "拉不到映像：連續失敗只通知一次" "$(notes)" 1
rm "$ST/pullfail"; run >/dev/null
touch "$ST/pullfail"; run >/dev/null
check "拉不到映像：恢復後再失敗會再通知" "$(notes)" 2

reset; echo sha256:new >"$ST/new"; touch "$ST/backupfail"
check "備份失敗：結束碼 1" "$(run)" 1
check "備份失敗：不重啟" "$(ups)" 0
run >/dev/null
check "備份失敗：重試也只通知一次" "$(notes)" 1
rm "$ST/backupfail"; run >/dev/null
check "備份恢復後：更新成功" "$(cat "$ST/running")" sha256:new

reset; echo sha256:new >"$ST/new"; touch "$ST/unhealthy"
check "新版本不健康：結束碼 1" "$(run)" 1
check "新版本不健康：已換回舊版" "$(cat "$ST/running")" sha256:old
n=$(ups)
run >/dev/null; run >/dev/null
check "失敗過的映像：不再重啟" "$(ups)" "$n"
echo sha256:newer >"$ST/new"; rm "$ST/unhealthy"
run >/dev/null
check "有更新的映像：會再試並成功" "$(cat "$ST/running")" sha256:newer

echo; echo "$pass 通過，$fail 失敗"
[ "$fail" -eq 0 ]
