# 📱 내 SKT 모니터

휴대폰 1회선의 **계약 정보, 데이터(기본·통합공유) 사용량과 소진 예상일, 음성·영상 잔여량, 월별 청구액**을 한 화면에서 보는 개인 대시보드입니다.

## 구조

| 파일 | 하는 일 |
|---|---|
| `index.html` | 화면 틀과 스타일 (GitHub Pages) |
| `js/config.js` | 데이터를 어디서 가져올지 (`API_URL`) |
| `js/store.js` | 저장소 어댑터: Google Sheets · JSON 파일(읽기 전용) · 이 브라우저(localStorage) |
| `js/calc.js` | 계산: 하루 평균, 월말 예상, 소진 예상일, 기간 대비 사용 속도, 붙여넣은 글자 읽기 |
| `js/app.js` | 화면 그리기 |
| `gas/Code.gs` | Google Apps Script 저장 API (`프로필`·`조회기록`·`청구` 탭) |
| `data/sample.json` | 예시 데이터 (데이터 형식 참고용) |

저장소를 바꿔도 화면 코드는 그대로입니다. 모든 저장소가 같은 형식(state)을 주고받습니다.

```json
{
  "carrier": "SKT", "plan": "...", "contractDate": "YYYY-MM-DD", "commitment": "...", "device": "...",
  "checks": [
    { "checkedAt": "YYYY-MM-DD", "period": { "start": "YYYY-MM-01", "end": "YYYY-MM-DD" },
      "data":  [ { "name": "기본 데이터", "totalGB": 0, "usedGB": 0, "remainingGB": 0 } ],
      "voice": [ { "name": "영상·부가전화", "totalMinutes": 0, "usedSeconds": 0, "remainingSeconds": 0 } ] }
  ],
  "bills": [ { "month": "YYYY-MM", "amount": 0 } ]
}
```

조회 한 건만 있는 형식(`checkedAt`, `data`, `voice`가 맨 위에 있는 JSON)도 그대로 읽습니다.

## 데이터 소스 바꾸기

- `?source=sheets` — Google Sheets (기본값, 처음 한 번 접속 토큰 입력)
- `?source=local` — 이 브라우저에 저장, 처음에는 `data/initial.json` → `data/sample.json` 순서로 채움
- `?source=json&json=<주소>` — JSON 파일을 읽기 전용으로 보기

개인 데이터(`data/initial.json`, `gas/Seed.gs`, `gas/Config.gs`)는 `.gitignore`로 저장소에서 뺐습니다.

## 설치 (Apps Script)

1. `gas/`를 Apps Script 프로젝트로 올립니다 (`clasp push`). `gas/Config.gs`에 `const SPREADSHEET_ID = '...'`를 두면 그 시트에 저장합니다.
2. 편집기에서 `setup`을 한 번 실행합니다. 권한 승인, 탭 생성, 초기 데이터, 토큰 메일 발송, 매일 오전 8시 알림이 한 번에 됩니다.
3. 웹 앱으로 배포합니다 (실행: 나, 액세스: 모든 사용자). 배포 주소를 `js/config.js`의 `API_URL`에 넣습니다.
4. 아이폰 Safari에서 열고 **공유 → 홈 화면에 추가** 하면 앱처럼 쓸 수 있습니다.
