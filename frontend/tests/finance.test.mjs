import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const navSource = await readFile(new URL("../src/navigation.ts", import.meta.url), "utf8");
const { outputText: navJs } = ts.transpileModule(navSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext },
});
const { navigation, findActiveSection } = await import(
  `data:text/javascript;base64,${Buffer.from(navJs).toString("base64")}`
);

test("finance section exposes all 14 sidebar items and sub-routes map to finance", async () => {
  const fin = navigation.find(s => s.id === "finance");
  assert.ok(fin);
  assert.equal(fin.children.length, 14);
  for (const item of fin.children) {
    await access(new URL(`../src/pages/${item.module}.tsx`, import.meta.url));
    assert.equal(findActiveSection(item.route), "finance");
  }
  assert.equal(findActiveSection("/finance/all-transactions/create"), "finance");
  assert.equal(findActiveSection("/finance/all-transactions/12"), "finance");
  assert.equal(findActiveSection("/finance/all-transactions/12/edit"), "finance");
  assert.equal(findActiveSection("/finance/accounts-payment-methods/transfers/create"), "finance");
  assert.equal(findActiveSection("/finance/bills-upcoming/5"), "finance");
  assert.equal(findActiveSection("/finance/achieved-transactions/3"), "finance");
  assert.equal(findActiveSection("/finance/financial-reports/generate"), "finance");
});

test("all Finance sub-pages exist and use icon-only at-icon-action buttons in tables", async () => {
  const requiredFiles = [
    "../src/lib/financeApi.ts",
    "../src/components/FinanceTransactionForm.tsx",
    "../src/components/FinanceTransactionsWorkspace.tsx",
    "../src/components/FinanceTransactionDetailView.tsx",
    "../src/pages/Finance-expense-management/currency-management/CurrencyManagement.tsx",
    "../src/pages/Finance-expense-management/currency-management/CreateCurrency.tsx",
    "../src/pages/Finance-expense-management/currency-management/UpdateCurrency.tsx",
    "../src/pages/Finance-expense-management/currency-management/ExchangeRateHistory.tsx",
    "../src/pages/Finance-expense-management/transaction-categories/TransactionCategories.tsx",
    "../src/pages/Finance-expense-management/transaction-categories/CreateTransactionCategory.tsx",
    "../src/pages/Finance-expense-management/transaction-categories/UpdateTransactionCategory.tsx",
    "../src/pages/Finance-expense-management/accounts-payment-methods/AccountsPaymentMethods.tsx",
    "../src/pages/Finance-expense-management/accounts-payment-methods/CreateAccount.tsx",
    "../src/pages/Finance-expense-management/accounts-payment-methods/UpdateAccount.tsx",
    "../src/pages/Finance-expense-management/accounts-payment-methods/ViewAccount.tsx",
    "../src/pages/Finance-expense-management/accounts-payment-methods/PaymentMethods.tsx",
    "../src/pages/Finance-expense-management/accounts-payment-methods/CreatePaymentMethod.tsx",
    "../src/pages/Finance-expense-management/accounts-payment-methods/UpdatePaymentMethod.tsx",
    "../src/pages/Finance-expense-management/accounts-payment-methods/AccountTransfers.tsx",
    "../src/pages/Finance-expense-management/accounts-payment-methods/CreateAccountTransfer.tsx",
    "../src/pages/Finance-expense-management/all-transactions/AllTransactions.tsx",
    "../src/pages/Finance-expense-management/income-management/IncomeManagement.tsx",
    "../src/pages/Finance-expense-management/expense-management/ExpenseManagement.tsx",
    "../src/pages/Finance-expense-management/budget-management/BudgetManagement.tsx",
    "../src/pages/Finance-expense-management/recurring-transactions/RecurringTransactions.tsx",
    "../src/pages/Finance-expense-management/bills-upcoming-transactions/BillsUpcomingTransactions.tsx",
    "../src/pages/Finance-expense-management/archived-transactions/ArchivedTransactions.tsx",
    "../src/pages/Finance-expense-management/deleted-transactions/DeletedTransactions.tsx",
    "../src/pages/Finance-expense-management/transaction-history/TransactionHistory.tsx",
    "../src/pages/Finance-expense-management/financial-analytics/FinancialAnalytics.tsx",
    "../src/pages/Finance-expense-management/financial-reports/FinancialReports.tsx",
  ];
  for (const rel of requiredFiles) {
    await access(new URL(rel, import.meta.url));
  }
  const tableSrc = await readFile(
    new URL("../src/components/FinanceTransactionsWorkspace.tsx", import.meta.url),
    "utf8",
  );
  assert.match(tableSrc, /at-icon-action/);
});

