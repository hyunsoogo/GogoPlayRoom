# 고고 오락실

Three.js 오락실(`index.html`, `arcade.js`)에서 오락기를 고르면 `games/` 아래의 게임이 iframe으로 열린다. 게임별 규칙은 각 게임 폴더의 `CLAUDE.md`에 있다.

## 다른 게임에 조이콘 붙이기

지금 조이콘을 쓸 수 있는 게임은 표창 시뮬레이터뿐이다. 연결은 오락실이 맡으므로, 새 게임에는 **입력을 받아 쓰는 코드만** 넣으면 된다. 본보기는 `games/shuriken/index.html`의 `arcadePad`, `padList()`, `rumble()`, `padHelp()`, `pollPad()`.

### 연결 구조
- 스위치 2 조이콘은 맥과 크롬이 게임패드로 인식하지 못한다. 루트의 `joycon2.js`가 Web Bluetooth로 연결해 `postMessage`로 게임 iframe에 넘긴다. `joycon2.js`는 게임마다 고칠 필요가 없다.
- 스위치 1 조이콘, 프로 컨트롤러는 맥 블루투스 설정에서 연결하고 `navigator.getGamepads()`로 읽는다(iframe의 `allow="gamepad"`는 이미 있음). 실제 기기로는 아직 시험하지 못했다.
- 크롬에서 `http://localhost:8080`(`오락실 열기.command`)으로 열어야 한다. 게임만 따로 열면 스위치 2 조이콘은 쓸 수 없다.
- 자동 연결: 크롬의 `chrome://flags/#enable-web-bluetooth-new-permissions-backend`를 켜면 `navigator.bluetooth.getDevices()`가 생기고, `joycon2.js`가 전에 허락한 조이콘의 신호를 기다렸다가 목록 없이 연결한다. 꺼져 있으면 연결 창에 켜는 방법이 나온다. 크롬 159에서는 기본으로 꺼져 있다.
- 오락실을 새로고침하면 조이콘 연결이 끊긴다. 게임만 나갔다 다시 켜면 연결은 유지되고 게임은 새 코드로 열린다.

### 주고받는 메시지
- 오락실 → 게임: `{ type: 'joycon2', pad }`. 입력이 올 때마다 온다. 끊기면 `pad`는 `null`.
  - `pad = { id, axes, buttons }`. `buttons`는 **true/false 배열**이라 Gamepad API의 `{ pressed, value }`와 다르다.
  - 받을 때 `e.source === parent && parent !== window`를 확인한다.
- 게임 → 오락실: `parent.postMessage({ type: 'joycon2-rumble', ms, k }, '*')`로 진동(`k`는 0~1, 최대 2초), `parent.postMessage('arcade-exit', '*')`로 나가기.

### 번호 (두 개를 함께 쓸 때, Gamepad API 표준 배열)
| 번호 | 버튼 | 번호 | 버튼 |
|---|---|---|---|
| 0 | B | 8 | − |
| 1 | A | 9 | + |
| 2 | Y | 10 | 왼쪽 스틱 누르기 |
| 3 | X | 11 | 오른쪽 스틱 누르기 |
| 4 | L | 12 | 방향 위 |
| 5 | R | 13 | 방향 아래 |
| 6 | ZL | 14 | 방향 왼쪽 |
| 7 | ZR | 15 | 방향 오른쪽 |

- `axes`: 0·1 왼쪽 스틱 가로·세로, 2·3 오른쪽 스틱 가로·세로. 오른쪽과 아래가 +. 가운데 0.2 정도는 무시한다.
- 한 개만 연결하면 가로로 잡은 것으로 보고 `axes`가 2개만 온다. 버튼은 0 아래, 1 오른쪽, 2 왼쪽, 3 위, 4 SL, 5 SR, 9 +(왼쪽 조이콘은 −).

### 버튼 배치 원칙 (사용자가 정함)
- **A는 공격**, **+는 ESC처럼 저장하고 오락실로 나가기**.
- 회피 동작이 있으면 스틱이나 방향 버튼을 같은 쪽으로 두 번 톡톡.

### 만들 때 주의
- 버튼은 게임 루프에서 매 프레임 읽고, 한 번만 눌려야 하는 동작은 이전 프레임과 비교한다.
- 키보드와 마우스 조작은 그대로 두고, 조이스틱을 쓸 때만 안내 문구를 바꾼다.
- 끊기면(`pad`가 `null`) 누르고 있던 입력을 모두 푼다.
- 다 되면 `README.md`의 조이콘 지원 게임 목록과 이 파일의 첫 문장을 고친다.
