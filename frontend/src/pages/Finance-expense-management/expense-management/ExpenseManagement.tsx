import FinanceTransactionsWorkspace from "../../../components/FinanceTransactionsWorkspace";
import ExpenseSummary from "./ExpenseSummary";

export default function ExpenseManagement() {
  return (
    <FinanceTransactionsWorkspace
      fixedType="expense"
      pageTitle="Expense Management"
      pageSubtitle="Monitor spending across categories, merchants, payment methods, receipts, and linked tasks."
      createRoute="/finance/expense-management/create"
      createLabel="Add Expense"
      detailRoutePrefix="/finance/expense-management"
      renderSummary={summary => <ExpenseSummary summary={summary} />}
      showCharts
    />
  );
}
