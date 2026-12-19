/**
 * 데이터를 어디서 가져올지 정합니다.
 *
 *  - API_URL 을 넣으면: Google Sheets(Apps Script 웹 앱)에 저장합니다. 토큰이 필요합니다.
 *  - API_URL 이 비어 있으면: 이 브라우저(localStorage)에 저장하고, 처음에는 JSON 파일로 채웁니다.
 *
 * 주소창에서 바꿔 볼 수도 있습니다.
 *   ?source=local              이 브라우저에 저장 (JSON으로 처음 채움)
 *   ?source=json&json=파일주소  JSON 파일을 읽기 전용으로 보기
 *   ?source=sheets             Google Sheets
 */
window.APP_CONFIG = {
  API_URL: 'https://script.google.com/a/macros/cap89.com/s/AKfycby0Aot7CDg0S1hyjLjwsT_ejIzjlHDwQ-d1DmFDL8eWh6pOq5KSrz9l9nqr6VoVH_cT_A/exec',
  // 처음 채울 JSON: 앞에서부터 찾아서 있는 파일을 씁니다.
  // data/initial.json 은 실제 데이터라 공개 저장소에 올리지 않습니다(.gitignore).
  seedJson: ['data/initial.json', 'data/sample.json']
};
