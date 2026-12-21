// No live bundle, navigation, script or subrequests in demo mode.
const shops = ["ねこ青果", "しば市場", "ことり堂", "こぐま屋", "うさぎ商店"];
const groceries = [
  ["🍅", "トマト", "1個", 98],
  ["🥦", "ブロッコリー", "1株", 168],
  ["🍊", "みかん", "1袋", 298],
  ["🍞", "食パン", "1斤", 158],
  ["🥕", "にんじん", "3本", 128],
  ["🍎", "りんご", "1個", 148],
] as const;

export const demo = `<!doctype html>
<html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>スーパーのチラシ｜デモ</title>
<style>
*{box-sizing:border-box}
body{background:#faf8f1;color:#203d37;font:16px/1.5 system-ui,sans-serif;margin:1em auto;width:min(94%,720px)}
h1{font-size:clamp(19px,5vw,26px)}small{font-size:14px;background:#ffedce;padding:4px 10px;border-radius:12px}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,112px),1fr));gap:6px}
input{position:absolute;opacity:0;width:1px;height:1px}
label,article{border:1px solid #dedfd5;background:white;border-radius:12px;text-align:center;padding:10px 4px}
label{cursor:pointer;font-weight:bold}input:focus-visible+label{outline:3px solid #2764c7}
input:checked+label{color:white;background:#14624b}
article{display:none;grid-column:1/-1;order:1;margin-top:6px;padding:12px}
input:checked+label+article{display:block}
h2{margin:4px 0 12px;font-size:20px}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(124px,1fr));gap:8px}
div{background:#fff7e7;padding:8px 0;border-radius:10px;font-size:13px}
span,strong{display:block;line-height:1.3}span{font-size:42px}strong{font-size:26px;color:#b13b20}
</style>
<h1>スーパーのチラシ <small>デモ</small></h1>
<p>すべて架空の店舗・商品価格です。</p>
<main aria-label="デモの店舗">
${shops
  .map(
    (
      shop,
      i,
    ) => `<input type="radio" name="shop" id="s${i}" ${i === 0 ? "checked" : ""}>
<label for="s${i}">${shop}</label>
<article><h2>${shop}のお買い得品</h2><section>
${groceries
  .map(
    (
      [icon, name, unit, price],
      j,
    ) => `<div><span aria-hidden="true">${icon}</span>${name} ${unit}
<strong>${price + ((i * (j + 1)) % 5) * 10}円</strong>税込</div>`,
  )
  .join("")}
</section></article>`,
  )
  .join("")}
</main></html>`;
