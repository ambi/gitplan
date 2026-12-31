import { expect, test } from "bun:test";
import { contentWidth, savedTaskWidth } from "./columns";

test("EDT-2: 列の幅を、見出しと欄のいちばん長い内容に合わせる", () => {
  const measure = (text: string) => text.length * 10;
  expect(contentWidth(["%", "0%", "100%"], measure)).toBe(40 + 18);
  expect(contentWidth(["Slack", "0"], measure)).toBe(50 + 18);
  // 先行タスクが多くても、表を占領しない。
  expect(contentWidth(["1,2,3,4,5,6,7,8,9,10,11,12"], measure)).toBe(180);
});

test("EDT-2: 保存したタスク名の幅を使い、極端な幅は扱える範囲に収める", () => {
  expect(savedTaskWidth(undefined, 230)).toBe(230);
  expect(savedTaskWidth(300, 230)).toBe(300);
  expect(savedTaskWidth(1, 230)).toBe(60);
  expect(savedTaskWidth(5000, 230)).toBe(900);
  expect(savedTaskWidth(Number.NaN, 230)).toBe(230);
});
