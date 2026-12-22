# CADCheck

AutoCAD **DWG** 도면의 정치수(소수점 오차)와 미세 직교 오차를 검수하는 Windows 데스크톱 프로그램.
도면은 로컬에서만 처리되며 외부로 전송되지 않습니다.

## 개발

```powershell
npm install
npm run dev        # 개발 모드 실행 (핫 리로드)
npm run typecheck
npm run dist       # 로컬에서 dist/CADCheck-Setup-x.y.z.exe 생성 (배포 안 함)
```

Node.js 22.12 이상 필요.

## 배포 (자동 업데이트)

```powershell
npm version patch          # 0.1.0 → 0.1.1, 커밋 + v0.1.1 태그 생성
git push --follow-tags     # GitHub Actions 가 빌드 후 Releases 에 게시
```

설치된 CADCheck 는 실행 3초 후(이후 6시간마다) 새 릴리즈를 확인하고, 백그라운드로 받은 뒤
상단 [재시작하여 업데이트] 버튼 또는 앱 종료 시 설치합니다.

## 라이선스

DWG 파싱에 [LibreDWG](https://www.gnu.org/software/libredwg/)(WASM 빌드 `@mlightcad/libredwg-web`, GPL-3.0)을
사용하므로 이 프로그램도 GPL-3.0-or-later 로 배포합니다.
