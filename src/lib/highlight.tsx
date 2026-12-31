/**
 * 把 @名字 染成亮色（提及高亮）。
 *
 * 名字可能是中文，也可能是 owner / agent-a 这类带连字符的标识，
 * 所以字符集里带上 - 和 _。
 */
export function highlight(text: string) {
  return text.split(/(@[\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9_-]*)/g).map((part, i) =>
    part.startsWith("@") ? (
      <span key={i} className="text-cyan-300 font-semibold">{part}</span>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}
