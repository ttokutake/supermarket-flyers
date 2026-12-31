import { expect, test } from "vitest";
import {
  currentIssue,
  fujiArticle,
  fujiLink,
  inageya,
  issueUrl,
  period,
  yaokoIssue,
  yaokoPages,
  yokado,
} from "./listings";
import { gardenThemes, verticalViewer } from "./official";

const now = new Date("2026-12-20T15:00:00Z");

test("浦和店の公式特集はそれぞれ日本時間の対象日だけ表示", () => {
  expect(gardenThemes(new Date("2026-11-30T14:59:59Z"))).toHaveLength(0);
  expect(
    gardenThemes(new Date("2026-11-30T15:00:00Z")).map((x) => x.period),
  ).toEqual(["12/1〜12/31"]);
  expect(gardenThemes(now)).toHaveLength(2);
  expect(
    gardenThemes(new Date("2026-12-31T15:00:00Z")).map((x) => x.period),
  ).toEqual(["12/3〜1/2"]);
  expect(gardenThemes(new Date("2027-01-02T15:00:00Z"))).toHaveLength(0);
});

test("ヤオコーは店舗・掲載時刻と対象日が合う同じ号の画像だけを返す", () => {
  const base = {
    flyer_id: 10,
    title: "12月21日（月）〜12月23日（水）号",
    viewer_url: "https://yap-pd.yaoko-net.com/app/flyer/1188/10",
    datetime_start: "2026-12-19T22:00:00Z",
    datetime_end: "2026-12-23T14:59:59Z",
  };
  const data = {
    shop_name: "浦和パルコ店",
    flyers: [{ ...base, title: "12月22日〜12月24日号" }, base],
  };
  const issue = yaokoIssue({ data }, now);
  expect(issue.title).toBe(base.title);
  expect(() =>
    yaokoIssue({ data: { ...data, shop_name: "別の店舗" } }, now),
  ).toThrow();
  expect(() =>
    yaokoIssue({ data }, new Date("2026-12-23T15:00:00Z")),
  ).toThrow();
  expect(() =>
    yaokoIssue(
      { data: { ...data, flyers: [{ ...base, flyer_id: "../" }] } },
      now,
    ),
  ).toThrow();
  const detail = {
    ...base,
    image: "assets/flyer/10/flyer_H_0_1.jpg",
    image2: "assets/flyer/10/flyer_H_1_1.jpg",
    page_count: 2,
  };
  expect(yaokoPages({ data: detail }, issue).images).toEqual([
    "https://yap-pd.yaoko-net.com/assets/flyer/10/flyer_H_0_1.jpg",
    "https://yap-pd.yaoko-net.com/assets/flyer/10/flyer_H_1_1.jpg",
  ]);
  for (const image2 of [
    "https://example.org/test.jpg",
    "assets/flyer/12/flyer_H_1_1.jpg",
    "assets/flyer/10/../flyer_H_1_1.jpg",
  ])
    expect(() => yaokoPages({ data: { ...detail, image2 } }, issue)).toThrow();
});

test("ヤオコーは上位の号が公開される瞬間に切り替え、公開終了時に次の号へ戻す", () => {
  const at = (ms: number) => new Date(now.getTime() + ms);
  const issue = (id: number, start: number, end: number) => ({
    flyer_id: id,
    title: "12/21〜12/23",
    viewer_url: `https://yap-pd.yaoko-net.com/app/flyer/1188/${id}`,
    datetime_start: at(start).toISOString(),
    datetime_end: at(end).toISOString(),
  });
  const data = {
    shop_name: "浦和パルコ店",
    flyers: [issue(1, 10000, 15000), issue(2, 5000, 20000), issue(3, 0, 30000)],
  };
  for (const [ms, id, until] of [
    [4999, "3", 5000],
    [5000, "2", 10000],
    [10000, "1", 15000],
    [15000, "2", 20000],
    [20000, "3", 30000],
  ] as const) {
    expect(yaokoIssue({ data }, at(ms))).toMatchObject({
      id,
      endsAt: now.getTime() + until,
    });
  }
});

test("コルソの別の広告や対象外の号を選ばない", () => {
  const list =
    '<p class="date">掲載日：2026-12-18</p><h4><a href="https://urawa-corso.com/shop/item_news.jsp?id=3&shopid=90100&inc=0">富士ガーデンチラシ(12/20～12/24）</a></h4>';
  const entry = fujiArticle(list, now);
  const news =
    '<a href="https://urawa-corso.com/shop/pdfimage.jsp?id=6">広告</a><article class="shopnewsitem cat1 main item"><p>掲載日：2026-12-18</p><h4>富士ガーデンチラシ(12/20～12/24）</h4><a href="https://urawa-corso.com/shop/pdfimage.jsp?id=7">詳細</a></article>';
  expect(fujiLink(news, entry).pdf).toBe(
    "https://urawa-corso.com/shop/pdfimage.jsp?id=7",
  );
  expect(() => fujiLink(news.replace("12/20", "12/12"), entry)).toThrow();
  expect(() => fujiArticle(list, new Date("2026-12-28"))).toThrow();
  expect(() => fujiArticle(list, new Date("2027-12-21"))).toThrow();
});

test("日本の深夜・年またぎ・期限切れ・予告を区別する", () => {
  const dates = "12/21（月）〜12/23（水）";
  expect(period(dates, new Date(now.valueOf() - 1))).toBeUndefined();
  expect(period(dates, now)?.label).toBe("12/21〜12/23");
  expect(period("12/21〜1/3", new Date("2027-01-02"))?.days).toBe(14);
  expect(period("12/19〜12/20", now)).toBeUndefined();
  expect(period("12/22〜12/26", now)).toBeUndefined();
  expect(period("12/21〜12/32", now)).toBeUndefined();
});
test("中黒の2日間は隣接日だけを対象にし、日本時間の翌日には除外する", () => {
  const label = "12/30(水)・12/31(木)";
  const start = Date.parse("2026-12-30T00:00:00+09:00");
  const end = Date.parse("2027-01-01T00:00:00+09:00");
  expect(period(label, new Date(start - 1))).toBeUndefined();
  for (const at of [start, end - 1]) {
    expect(period(label, new Date(at))).toMatchObject({
      label: "12/30〜12/31",
      days: 2,
      endsAt: end,
    });
  }
  expect(period(label, new Date(end))).toBeUndefined();
  expect(period("12/30・31", new Date(start))?.days).toBe(2);
  expect(period("12/29・31", new Date(start))).toBeUndefined();
  expect(period("12/29・12/31", new Date(start))).toBeUndefined();
  expect(period("12/31・1/1", new Date(end))?.days).toBe(2);
  expect(period("12/25〜1/3", new Date(end))?.days).toBe(10);
});

test("先行号から同じ店の期間内の号だけを選ぶ", () => {
  const links =
    '<a href="/flyers/00502/7/99">12/22〜12/24</a><a href="/flyers/00502/6/88">12/19〜12/21</a>';
  expect(currentIssue(links, now)).toBe(
    "https://promo.hatobase.jp/flyers/00502/6/88",
  );
  const dates =
    '<a href="/flyers/00502/7/99"><span title="A > B 12/21〜12/21">12/15〜12/18</span></a><a href="/flyers/00502/6/88"><b>12/19</b>〜<b>12/21</b></a>';
  expect(currentIssue(dates, now)).toBe(
    "https://promo.hatobase.jp/flyers/00502/6/88",
  );
  expect(() => issueUrl("https://example.org/flyers/00502/6/88")).toThrow();
  expect(() => issueUrl("/flyers/00999/6/88")).toThrow();
  expect(() => issueUrl("/flyers/00502/6/88?x=1")).toThrow();
});
test("浦和店の表裏だけ返す。画像の重複・他社・別店舗を除く", () => {
  const root = "https://content.hatobase.jp/flyer_details/25/main_image_";
  const front = `${root}front.progressive.jpeg`;
  const back = `${root}back.progressive.jpeg`;
  const img = (src: string, shop = "浦和店") =>
    `<img src="${src}" alt="イトーヨーカドー ${shop} 12/21〜12/23">`;
  const data =
    '<meta name="description" content="12/21〜12/23">' +
    img(front) +
    img(front) +
    img(back) +
    img("https://example.org/test.jpeg");
  expect(yokado(data, now).images).toEqual([front, back]);
  expect(() => yokado(data.replaceAll("浦和店", "別店舗"), now)).toThrow();
  expect(() => yokado(data, new Date("2026-12-24"))).toThrow();
});
test("いなげやは店舗ページが案内する有効なスマホ版に限定", () => {
  const url = "https://inageya-web.net/daily_chirashi_a?utm_source=web";
  const html = `いなげや浦和ときわ店<li>スマホ版<a url="${url}"></a><div class="chirashiData">12/19（土）～12/22（火）</div></li>`;
  expect(inageya(html, now).viewer).toBe(url);
  const unrelated = html
    .replace("12/19（土）～12/22（火）", "未定")
    .replace("</li>", "<p>ポイントキャンペーン 12/20〜12/22</p></li>");
  expect(() => inageya(unrelated, now)).toThrow("No current viewer");
  expect(inageya(html.replace("12/19", "<div>12/19</div>"), now).period).toBe(
    "12/19〜12/22",
  );
  expect(() => inageya(html, new Date("2026-12-23"))).toThrow();
  expect(verticalViewer(url.replace("inageya-web.net", "example.org"))).toBe(
    false,
  );
  expect(verticalViewer(`${url}&url=bad`)).toBe(false);
});

const fujiItem = (id: number, dates: string, posted = "2026-12-25") =>
  `<p class="date">掲載日：${posted}<span class="ico_new">NEW</span></p>
    <h4><a href="https://urawa-corso.com/shop/item_news.jsp?id=${id}&shopid=90100&inc=0">富士ガーデンチラシ(${dates}）</a></h4>`;

test("富士は掲載済みの予告も選べ、販売終了の翌日には除外する", () => {
  const preview = fujiItem(1, "12/29～12/31");
  const today = new Date("2026-12-26T23:53:00+09:00");
  expect(fujiArticle(preview, today).period).toBe("12/29〜12/31");
  const both =
    preview + fujiItem(2, "12/25～12/28") + fujiItem(3, "12/20～12/24");
  expect(fujiArticle(both, today)).toMatchObject({
    period: "12/25〜12/28",
    periods: ["12/25〜12/28", "12/29〜12/31"],
  });
  expect(
    fujiArticle(both, today, encodeURIComponent("12/29〜12/31")).period,
  ).toBe("12/29〜12/31");
  expect(fujiArticle(both, today, "https://other.invalid").period).toBe(
    "12/25〜12/28",
  );
  expect(() =>
    fujiArticle(preview, new Date("2026-12-24T14:59:59.999Z")),
  ).toThrow();
  expect(fujiArticle(preview, new Date("2026-12-24T15:00:00Z")).endsAt).toBe(
    Date.parse("2026-12-31T15:00:00Z"),
  );
  expect(
    fujiArticle(preview, new Date("2026-12-31T14:59:59.999Z")).period,
  ).toBe("12/29〜12/31");
  expect(() =>
    fujiArticle(preview, new Date("2026-12-31T15:00:00Z")),
  ).toThrow();
  for (const dates of ["12/30～1/3", "1/1～1/3"]) {
    expect(fujiArticle(fujiItem(4, dates), today).endsAt).toBe(
      Date.parse("2027-01-03T15:00:00Z"),
    );
    expect(() =>
      fujiArticle(fujiItem(4, dates), new Date("2027-01-03T15:00:00Z")),
    ).toThrow();
  }
});

test("富士は現行号を先に並べ、各組の掲載順と同じ期間の最初の記事を保つ", () => {
  const jan1 = "1/1〜1/3";
  const dec31 = "12/31〜1/2";
  const dec30 = "12/30〜12/31";
  const list =
    fujiItem(1, jan1) +
    fujiItem(2, dec31) +
    fujiItem(3, dec30) +
    fujiItem(4, dec31);
  for (const [date, periods] of [
    ["2026-12-30", [dec30, jan1, dec31]],
    ["2026-12-31", [dec31, dec30, jan1]],
    ["2027-01-01", [jan1, dec31]],
  ] as const) {
    const at = new Date(`${date}T00:00:00+09:00`);
    expect(fujiArticle(list, at)).toMatchObject({
      period: periods[0],
      periods,
    });
    expect(fujiArticle(list, at, encodeURIComponent(dec31)).url).toContain(
      "?id=2&",
    );
  }
  const newYear = new Date("2027-01-01T00:00:00+09:00");
  expect(fujiArticle(list, newYear, encodeURIComponent(dec30)).period).toBe(
    jan1,
  );
});
