// Ekran ładowania stron serwerowych (pliki loading.tsx): widać go od razu po kliknięciu linku,
// zanim serwer wczyta dane. Bez danych i bez logowania: tylko szkielet i tekst dla czytników ekranu.
export default function PageLoading({ label }: { label: string }) {
  return <main className="chat">
    <div className="app-header-bar" aria-hidden="true">
      <span className="app-brand"><span className="app-brand-mark">✳</span><span className="app-brand-name">LABA Super Agent</span></span>
    </div>
    <div className="page-loading">
      <p className="status" role="status">{label}</p>
      <div className="skeleton skeleton--title" aria-hidden="true" />
      <div className="skeleton" aria-hidden="true" />
      <div className="skeleton" aria-hidden="true" />
      <div className="skeleton" aria-hidden="true" />
    </div>
  </main>;
}
