#!/bin/bash
set -u
cd /server

PORT="${PORT:-10000}"

# 1) Render üçün sadə HTTP health server (UptimeRobot ping-i bura gəlir)
(
  while true; do
    printf 'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok' \
      | nc -l "$PORT" -q 1 >/dev/null 2>&1 || sleep 1
  done
) &

# 2) playit.gg tunel (PLAYIT_SECRET env dəyişəni ilə)
if [ -n "${PLAYIT_SECRET:-}" ]; then
  /opt/playit --secret "$PLAYIT_SECRET" &
else
  echo "XƏBƏRDARLIQ: PLAYIT_SECRET təyin edilməyib, oyunçular qoşula bilməyəcək."
fi

# 3) Minecraft serveri (512 MB limitə uyğun)
exec java \
  -Xms192M -Xmx288M \
  -XX:+UseSerialGC \
  -XX:MaxMetaspaceSize=96M \
  -XX:+DisableExplicitGC \
  -Dcom.mojang.eula.agree=true \
  -jar paper.jar --nogui
