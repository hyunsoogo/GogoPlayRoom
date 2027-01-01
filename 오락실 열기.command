#!/bin/bash
# 더블클릭하면 로컬 서버를 켜고 브라우저로 오락실을 연다. 이 창을 닫으면 서버도 꺼진다.
# 동전과 비밀번호는 주소(포트 포함)별로 저장되므로 포트를 고정한다.
cd "$(dirname "$0")" || exit 1
PORT=8080
URL="http://localhost:$PORT/index.html"
# 여는 주소 뒤에 시각을 붙여 브라우저가 기억해 둔 예전 페이지 대신 새 페이지를 열게 한다.

is_arcade() { curl -s --max-time 2 "$URL" | grep -q '<title>GogoPlayRoom</title>'; }

if is_arcade; then
  echo "오락실이 이미 켜져 있어요. 브라우저를 엽니다."
  open "$URL?t=$(date +%s)"
  exit 0
fi

python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null' EXIT
trap 'exit 0' INT TERM HUP

for _ in $(seq 1 25); do
  kill -0 "$SERVER" 2>/dev/null || break
  if is_arcade; then
    echo "오락실이 열렸어요! 다 놀고 나면 이 창을 닫으세요."
    open "$URL?t=$(date +%s)"
    wait "$SERVER"
    exit 0
  fi
  sleep 0.2
done

echo "서버를 켜지 못했어요. 다른 프로그램이 $PORT 포트를 쓰고 있거나 python3가 없을 수 있어요."
read -r -p "Enter를 누르면 닫힙니다."
