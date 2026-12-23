# 개발 안내

Node.js 22.12 이상이 필요합니다.

```powershell
npm install
npm run dev        # 개발 모드 실행 (핫 리로드)
npm run typecheck
npm run dist       # 로컬에서 dist/CADCheck-Setup-x.y.z.exe 생성 (배포 안 함)
```

## 배포 (자동 업데이트)

1. `docs/releases/v<새 버전>.md`에 릴리즈 노트를 씁니다. (`### 새 기능` / `### 수정` 아래 불릿 목록)
2. 버전을 올리고 태그를 푸시합니다.

```powershell
npm version patch          # 버전 증가, 커밋 + 태그 생성
git push --follow-tags     # GitHub Actions 가 빌드 후 Releases 에 게시
```

설치된 CADCheck는 실행 3초 후, 이후 6시간마다 새 릴리즈를 확인합니다. 백그라운드로 받은 뒤
**재시작하여 업데이트** 버튼을 누르거나 앱을 종료할 때 설치합니다.
