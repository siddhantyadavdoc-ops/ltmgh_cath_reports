/* Puts the scoring rules and out/options-data.json into the options page:
     node audit/tools/build-artifact.js  ->  audit/out/options.html */
"use strict";
const fs = require("fs");
const path = require("path");
const A = path.join(__dirname, "..");
const t = fs.readFileSync(path.join(A, "artifact", "template.html"), "utf8");
const data = fs.readFileSync(path.join(A, "out", "options-data.json"), "utf8").replace(/</g, "\\u003c");
const score = fs.readFileSync(path.join(A, "lib", "score.js"), "utf8");
const out = t.replace("/*SCORE*/", function () { return score; }).replace("/*DATA*/", function () { return data; });
fs.writeFileSync(path.join(A, "out", "options.html"), out);
console.log("audit/out/options.html " + Math.round(out.length / 1024) + " KB");
