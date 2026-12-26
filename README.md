# KORUS Toolkit

[KORUS](https://knue.korus.ac.kr/)에서 쓰는 Chrome 및 Edge용 확장 프로그램입니다.

- **업무메일** — 설정에 저장한 문구를 새 메일과 답장 본문 맨 앞에 넣습니다.
- **이수증 자동 입력** — PDF 이수증을 첨부하면 연수 정보를 읽어 입력합니다. ‘이수증 자동 입력’ 창에서 과정명과 교육기관을 확인하고 보류된 항목은 직접 입력하세요.

## 빌드와 설치

Chromium 기반 브라우저용 Manifest V3 확장 프로그램으로, TypeScript와 Vite를 사용합니다. 저장소 루트에서 다음 명령을 실행하세요.

```sh
pnpm install
pnpm build
```

Chrome 또는 Edge의 확장 프로그램 관리 화면에서 개발자 모드를 켜고 압축을 푼 확장 프로그램을 불러오는 메뉴에서 `dist/` 폴더를 선택하세요.

테스트는 `pnpm test`, 타입 검사는 `pnpm typecheck`로 실행합니다. [기술 스택](docs/design/chrome-extension-stack.md)과 [개발 제약 사항](docs/)은 문서에서, 다음 작업은 [task-queue 이슈](https://github.com/kadragon/korus-toolkit/labels/task-queue)에서 확인하세요.
