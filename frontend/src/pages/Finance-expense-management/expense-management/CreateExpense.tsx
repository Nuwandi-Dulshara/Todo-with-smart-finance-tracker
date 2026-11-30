import FinanceTransactionForm from "../../../components/FinanceTransactionForm";

export default function CreateExpense() {
  return (
    <FinanceTransactionForm
      mode="create"
      fixedType="expense"
      pageTitle="Add Expense"
      pageSubtitle="Record an expense, attach a receipt, link a task, and update budgets automatically."
      backRoute="/finance/expense-management"
    />
  );
}

