#!/usr/bin/env python3
"""arcade.js의 GAMES 스크린샷을 축소해 screenshots.js(data URI)로 만든다.

index.html을 더블클릭(file://)으로 열면 브라우저가 이미지 파일을 WebGL 텍스처로
쓰는 것을 막아 오락기 화면이 검게 나온다. data URI는 막히지 않는다.
스크린샷을 추가하거나 바꾼 뒤 실행: python3 tools/build-screenshots.py (macOS sips 사용)
"""
import base64, json, pathlib, re, subprocess, tempfile

root = pathlib.Path(__file__).resolve().parent.parent
games = (root / 'arcade.js').read_text(encoding='utf-8').split('const GAMES = [', 1)[1].split('\n];', 1)[0]
paths = re.findall(r"^\s*screenshot: '([^']+)'", games, re.M)

shots = {}
with tempfile.TemporaryDirectory() as tmp:
    out = pathlib.Path(tmp) / 'shot.jpg'
    for p in paths:
        subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', '640',
                        str(root / p), '--out', str(out)], check=True, stdout=subprocess.DEVNULL)
        shots[p] = 'data:image/jpeg;base64,' + base64.b64encode(out.read_bytes()).decode()

(root / 'screenshots.js').write_text(
    '// 자동 생성 파일: tools/build-screenshots.py\n'
    'window.GAME_SCREENSHOTS = ' + json.dumps(shots, ensure_ascii=False, indent=2) + ';\n', encoding='utf-8')
print(f'screenshots.js: {len(shots)}개')
