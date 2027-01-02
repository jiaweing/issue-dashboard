import { expect, test } from "@playwright/test"
import { find } from "../src/lib/find"

const repos = ["titantf/.github", "titantf/games", "other/my-titan", "titantf/titan-maps", "titantf/titan", "acme/issue-dashboard"]
const wordsOf = (full: string) => ({ name: full.slice(full.indexOf("/") + 1), more: [full, full.slice(0, full.indexOf("/"))] })
const names = (text: string, tie?: (a: string, b: string) => number) => find(repos, text, wordsOf, tie).map((f) => f.one)

test("the best comes first", () => {
  expect(names("titan")).toEqual(["titantf/titan", "titantf/titan-maps", "other/my-titan", "titantf/.github", "titantf/games"])
  expect(names("titantf/titan")).toEqual(["titantf/titan", "titantf/titan-maps"])
  expect(names("GitHub")).toEqual(["titantf/.github"])
  expect(names("issue dash")).toEqual(["acme/issue-dashboard"])
  expect(names("dash issue")).toEqual(["acme/issue-dashboard"])
  expect(names("acme dash")).toEqual(["acme/issue-dashboard"])
  expect(names("  ")).toEqual(repos)
})
test("equal ones go by the tie", () => {
  const last = (a: string, b: string) => Number(b === "titantf/games") - Number(a === "titantf/games")
  expect(names("titantf", last)[0]).toBe("titantf/games")
  expect(names("titan", last)[0]).toBe("titantf/titan")
})
test("a small typing mistake still finds it, and only when nothing else fits", () => {
  for (const text of ["tiatn", "titn", "titann"]) expect(names(text)).toContain("titantf/titan")
  expect(names("dashbord")).toEqual(["acme/issue-dashboard"])
  expect(names("maps")).toEqual(["titantf/titan-maps"])
  expect(names("xyz")).toEqual([])
})
test("the letters that fit are marked", () => {
  const marks = (text: string, at: string) => find(repos, text, wordsOf).find((f) => f.one === at)?.marks
  expect(marks("titan", "other/my-titan")).toEqual([[3, 8]])
  expect(marks("dash issue", "acme/issue-dashboard")).toEqual([[0, 5], [6, 10]])
  expect(marks("titan", "titantf/games")).toEqual([])
})
