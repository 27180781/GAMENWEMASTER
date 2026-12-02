/**
 * «חידון חילוץ» (src/app/rescueQuiz.ts): פס בתחתית מסך השאלה אחרי חשיפת
 * התשובה — מי חזר למשחק, או שאף אחד לא חולץ הפעם. לא חוסם: הרווח ממשיך כרגיל.
 */

const SHOWN = 12;

export function RescueBanner({ ids, nameOf }: { ids: readonly string[]; nameOf: (voterId: string) => string }) {
  const names = ids.slice(0, SHOWN).map((id) => nameOf(id));
  const more = ids.length - names.length;
  return (
    <div className="rescue-banner" role="status" dir="rtl">
      <span className="rescue-banner-icon">🛟</span>
      {ids.length === 0 ? (
        <span className="rescue-banner-title">אף אחד לא חולץ הפעם</span>
      ) : (
        <>
          <span className="rescue-banner-title">חזרו למשחק:</span>
          <span className="rescue-banner-names">
            {names.map((name, i) => (
              <span key={ids[i]} className="rescue-banner-name" style={{ animationDelay: `${i * 0.12}s` }}>
                {name}
              </span>
            ))}
            {more > 0 && <span className="rescue-banner-name">ועוד {more}</span>}
          </span>
        </>
      )}
    </div>
  );
}
