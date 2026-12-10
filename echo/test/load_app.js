/* Loads the app's logic parts (no screens) into a sandbox for node tests. */
"use strict";
const vm = require("vm");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

function loadLogic(parts) {
  const dom = new JSDOM("<!DOCTYPE html><body></body>");
  const sandbox = { console, atob, btoa, TextEncoder, TextDecoder, DataView, Uint8Array, Uint32Array, ArrayBuffer, Promise, JSON, Math, Date,
    DOMParser: dom.window.DOMParser, DecompressionStream, Response, Blob, document: dom.window.document, window: dom.window,
    setTimeout, clearTimeout, APP_VERSION: "test" };
  vm.createContext(sandbox);
  (parts || ["10_engine.js", "20_schema.js", "30_docx.js"]).forEach((p) => {
    const file = path.join(__dirname, "..", "src", "app", p);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  });
  const get = (expr) => vm.runInContext(expr, sandbox);
  return { sandbox, get };
}
module.exports = { loadLogic };
