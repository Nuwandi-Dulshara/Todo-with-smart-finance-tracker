import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/personalFinanceMoney.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { formatMinorMoney, minorAmountText } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("personal finance money preserves minor units at the configured precision", () => {
  assert.equal(formatMinorMoney("USD", 7, 2), "USD 0.07");
  assert.equal(formatMinorMoney("JPY", 200, 0), "JPY 200");
  assert.equal(formatMinorMoney("BHD", -5123, 3), "BHD −5.123");
  assert.equal(minorAmountText(0, 6), "0.000000");
});
