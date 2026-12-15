# keyword-on (키워드온)

네이버 블로거를 위한 키워드 검색량 비교, 연관 키워드 탐색, 글감·제목·목차 준비 웹 서비스입니다.

## 주요 기능
- PC·모바일 검색량, 연관 키워드, 블로그 문서 수 및 검색 추이 조회
- 관심 주제 기반 글감 추천 및 제목·목차 초안 관리
- Cloudflare Workers 기반 배포 구조

## 로컬 테스트 및 검증

Node.js 24 이상 환경에서 실행합니다.

```powershell
npm.cmd run test
npm.cmd run build
```

## 보안 및 개인정보
- API 키·비밀값은 저장소에 포함하지 않으며, 배포 환경 변수(Secrets)로만 주입합니다.
- 취약점 제보는 [SECURITY.md](SECURITY.md)를 참고하세요.

## 라이선스
[MIT License](LICENSE)
