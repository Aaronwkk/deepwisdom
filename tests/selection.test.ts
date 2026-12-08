import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applySelectedText,
  locateSelectedText,
} from "../src/projects/selection";

test("HTML text edits preserve neighboring elements and every other file even if candidate removes them", () => {
  const base = [
    {
      path: "index.html",
      content:
        '<h1 data-edit-id="target">same</h1><p data-edit-id="other">same</p>',
    },
    { path: "app.js", content: "const original = true;" },
  ];
  const candidate = [
    {
      path: "index.html",
      content: '<h1 data-edit-id="target">new &amp; &lt;text&gt;</h1>',
    },
    { path: "app.js", content: "unwanted()" },
  ];
  const result = applySelectedText(base, candidate, "target");
  assert.equal(
    result[0].content,
    '<h1 data-edit-id="target">new &amp; &lt;text&gt;</h1><p data-edit-id="other">same</p>',
  );
  assert.deepEqual(result[1], base[1]);
});

test("JSX text edits preserve source layout and escape text syntax", () => {
  const base = [
    {
      path: "src/App.tsx",
      content:
        'export default () => <main><h1 data-edit-id="title">old</h1><p>keep</p></main>;',
    },
  ];
  const candidate = [
    {
      path: "src/App.tsx",
      content:
        'export default () => <h1 data-edit-id="title">{"new {value}"}</h1>;',
    },
  ];
  const result = applySelectedText(base, candidate, "title");
  assert.equal(locateSelectedText(result, "title").text, "new {value}");
  assert.ok(result[0].content.includes("<p>keep</p>"));
});

test("ambiguous identifiers and nested markup are rejected", () => {
  assert.throws(
    () =>
      locateSelectedText(
        [
          {
            path: "index.html",
            content: '<p data-edit-id="x">one</p><p data-edit-id="x">two</p>',
          },
        ],
        "x",
      ),
    /唯一/,
  );
  assert.throws(
    () =>
      locateSelectedText(
        [
          {
            path: "index.html",
            content: '<p data-edit-id="x"><b>nested</b></p>',
          },
        ],
        "x",
      ),
    /只包含文本/,
  );
});
