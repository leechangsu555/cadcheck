import { FolderIcon, GapIcon, LengthIcon, Logo, SkewIcon } from './icons'

const CHECKS = [
  { icon: <LengthIcon />, title: '선 길이', text: '3600.5처럼 정치수가 아닌 선' },
  { icon: <SkewIcon />, title: '미세 직교', text: '89.92°처럼 살짝 틀어진 선' },
  { icon: <GapIcon />, title: '선 사이 간격', text: '벽·기둥 사이가 정치수인지' }
]
const STEPS = [
  'DWG 도면을 엽니다. 외부 참조 도면도 함께 읽습니다.',
  '왼쪽에서 검사할 레이어를 체크합니다.',
  '오른쪽 목록을 누르면 해당 위치로 확대됩니다.'
]

/** 도면을 열기 전 첫 화면 */
export function StartScreen(p: { onOpen: () => void; onSample: () => void }): React.JSX.Element {
  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto flex max-w-5xl items-start gap-4">
        <section className="flex w-80 shrink-0 flex-col items-center rounded-2xl border border-cad-border bg-cad-panel px-6 py-8">
          <Logo size={48} />
          <h1 className="mt-3 text-base font-bold">CADCheck</h1>
          <button
            onClick={p.onOpen}
            className="mt-5 flex items-center gap-2 rounded-full bg-cad-ink px-5 py-2 font-semibold text-white hover:bg-cad-ink/85"
          >
            <FolderIcon /> DWG 열기
          </button>
          <button onClick={p.onSample} className="mt-2 rounded-full px-4 py-1.5 text-cad-accent hover:bg-cad-accent-soft">
            샘플 도면으로 써 보기
          </button>
          <p className="mt-5 w-full border-t border-cad-border pt-4 text-center text-xs leading-5 text-cad-muted">
            파일을 이 창에 끌어다 놓아도 열립니다.
            <br />
            도면은 읽기만 하며 수정하지 않습니다.
          </p>
        </section>

        <section className="min-w-0 flex-1 rounded-2xl border border-cad-border bg-cad-panel p-6">
          <h2 className="font-bold">확인할 수 있는 것</h2>
          <div className="mt-3 grid grid-cols-3 gap-3">
            {CHECKS.map((c) => (
              <div key={c.title} className="flex flex-col items-center rounded-xl border border-cad-border px-3 py-5 text-center">
                <span className="text-cad-muted">{c.icon}</span>
                <span className="mt-2 font-semibold">{c.title}</span>
                <span className="mt-1 text-xs break-keep text-cad-muted">{c.text}</span>
              </div>
            ))}
          </div>
          <h2 className="mt-6 font-bold">사용 순서</h2>
          <ol className="mt-3 space-y-2">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-3 rounded-lg bg-cad-panel-2 px-3 py-2">
                <span className="w-4 text-center font-semibold text-cad-accent">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  )
}
