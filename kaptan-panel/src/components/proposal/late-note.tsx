import "./oneri-outside.css";

/**
 * A suggestion caught up late: the notice came while KAPtan was off, its usual buy time had passed, and KAPtan
 * checked it later at the price of that moment. Said plainly above the story, with both times.
 */
export function LateNote({ text }: { text: string }) {
  return (
    <aside className="oneri-outside oneri-late" aria-label="Geç yakalanan öneri">
      <p className="oneri-outside-head">{text}</p>
      <p>
        Bu bildirim geldiğinde KAPtan kapalıydı. Olağan alım zamanı geçtiği için KAPtan onu sonradan, o anki fiyatla
        yeniden değerlendirdi; fiyat çoktan kaçmış olsaydı öneri yapmazdı.
      </p>
    </aside>
  );
}
