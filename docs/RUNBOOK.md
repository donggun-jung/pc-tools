# pc-tools 운영 절차

다음 세션이 이 문서만 보고 도구를 추가·릴리스하고 페이지를 다시 배포할 수 있게 쓴다.

## 구성

| 무엇 | 어디 |
|---|---|
| 도구 소스 | `windows/<도구>/`, `mac/<도구>/` (도구마다 README.md) |
| 도구 목록 | `catalog.json` — 페이지가 `https://raw.githubusercontent.com/donggun-jung/pc-tools/main/catalog.json`을 직접 읽는다 |
| 다운로드 파일 | GitHub Releases (태그 `<도구 id>-v<버전>`) |
| 페이지 | `site/index.html` + `site/app.js`(목록 렌더) + `site/catalog.json`(GitHub을 못 읽을 때 쓰는 사본) → VPS `/opt/pc-tools/site/` |
| 서버 | 컨테이너 `pc-tools`(nginx:1.27-alpine, 네트워크 `investor-profiler_default`, 외부 포트 없음) · 중앙 Caddy `tools.jdg.dev` → `pc-tools:80` · Kuma `tools-https` |
| 서버 배포 기록·롤백 | `donggun-jung/vps-ops-recovery` `reports/20261012_tools_jdg_dev_deploy_plan.md` |
| 사규 등재 | `donggun-jung/company-operations` `governance/projects.yml`의 `pc-tools`, `governance/apps.yml`의 `tools` |

## 커밋 규칙

브랜치·PR로 main에 반영한다(ruleset, squash). 커밋에는 company-operations `governance/AGENT_IDENTITY.md`의 트레일러 6종(`Agent-Tool`·`Agent-Model`·`Agent-Session`·`Agent-Machine`·`Task-Ref`·`Co-authored-by`)을 빈 줄 없이 한 덩어리로 붙인다.

## Windows 도구 새 버전 (예: MonitorSaver)

1. 소스 수정 + 소스 안의 버전 상수(`Program.Version`) 올리기 + 도구 README 변경 내역.
2. PR → GitHub Actions `windows-release`가 Windows에서 빌드하고 `-quit` 실행 확인까지 한다. 초록이면 머지.
3. main에서 태그: `git tag monitorsaver-v<버전> && git push origin monitorsaver-v<버전>`
   → Actions가 다시 빌드해서 Release(`MonitorSaver-<버전>.zip` + `.sha256`)를 만든다. 태그 버전과 소스 버전이 다르면 실패한다.
4. Release가 생긴 것을 확인한 **뒤에** `catalog.json`의 `version`·`released`·`download`·`checksum`·`sha256`을 고치는 PR → 머지.
   `sha256`은 Release의 `.sha256` 자산 값(소문자 16진 64자)을 넣고, zip을 저장하지 않고 흘려 계산한 값과 같은지 대조한다:
   `curl -sL <.sha256 주소>` 와 `curl -sL <zip 주소> | shasum -a 256` 의 앞 64자가 같아야 한다. 다르면 넣지 않는다.
   이 저장소의 워크플로가 만든 파일인지는 `gh attestation verify <zip> -R donggun-jung/pc-tools`로 확인한다(증명은 태그 릴리스 잡이 붙인다).
   페이지는 몇 분 안에 새 목록을 보여준다(GitHub raw 캐시 최대 5분). 서버 재배포는 필요 없다.
5. 실제 윈도우 PC에서 받은 zip으로 한 번 실행해 본다(에이전트는 Windows를 직접 돌릴 수 없다).

## 새 도구 추가

- Windows: `windows/<도구>/` + README. 빌드가 필요한 도구면 `.github/workflows/windows-release.yml`에 같은 모양의 job과 태그 패턴(`<도구 id>-v*`)을 추가한다.
- Mac: `mac/<도구>/` + README. 스크립트형 도구는 폴더를 zip으로 묶어 Release에 올리는 workflow를 같은 방식으로 추가한다.
- `catalog.json`에 항목 추가. 필드: `id`, `name`, `platform`(`windows`|`mac`), `version`, `released`, `summary`, `hotkey`(선택), `hotkey_action`(선택), `details`[], `requirements`, `download`, `checksum`, `sha256`(선택, 소문자 16진 64자 — 형식이 틀리면 페이지는 값을 숨기고 `.sha256` 링크만 보인다), `source`, `steps`[].
  페이지는 `https://github.com/donggun-jung/pc-tools/` 아래의 링크만 보여준다: `download`·`checksum`은 `releases/download/…`, `source`는 `tree/…` 또는 `blob/…`.

## 페이지(site/) 자체를 바꿀 때

1. 디자인 원본: Claude Design 프로젝트 "tools.jdg.dev — 도구 다운로드 페이지" (`Page.dc.html`). 시각 변경은 원본부터 고친 뒤 `site/index.html`에 옮긴다.
2. `cp catalog.json site/catalog.json` (사본 동기화) → `node tests/site-app.test.js` 전부 PASS.
3. 보안 규칙: 페이지는 인라인 스크립트도 인라인 스타일도 쓰지 않는다(`infra/nginx-default.conf`의 CSP가 `script-src 'self'`, `style-src`에 `'unsafe-inline'` 없음). 스타일은 `site/style.css`, SUIT 글꼴은 `site/fonts/`(OFL, 라이선스 파일 동봉)에서 직접 낸다. 새 외부 출처(글꼴·API)가 생기면 CSP 목록도 같이 고치고, 고친 nginx 설정은 서버의 `/opt/pc-tools/nginx-default.conf`에도 반영해야 한다(컨테이너 재시작 필요 — 서버 절차는 vps-ops-recovery).
4. 원격 목록은 `textContent`로만 그리고, 링크는 URL 정규화 뒤 이 저장소의 정해진 경로만 허용한다(다운로드·확인값은 `releases/download/`, 설명·소스는 `tree/`·`blob/`). 비었거나 깨진 목록은 이미 보이는 목록을 지우지 않는다.
5. PR → 머지 → `scripts/deploy.sh` (rsync + 확인. 컨테이너 재시작 불필요). 라이브 변경은 오너 승인 대상(`apps.yml` `deploy_approval: owner`).
   사이트 파일과 nginx 설정을 같이 바꿨으면 **사이트 파일을 먼저, nginx 설정과 컨테이너 재시작은 그다음**에 한다(설정을 먼저 바꾸면 옛 페이지의 인라인 스타일이 새 CSP에 막혀 서식이 빠진다. 사이트를 먼저 올리면 옛 CSP가 자체 글꼴만 막아 잠깐 대체 글꼴로 보인다).

## 확인

```
curl -s -o /dev/null -w "%{http_code}\n" https://tools.jdg.dev/
curl -s https://tools.jdg.dev/health
```
