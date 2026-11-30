import FinanceTransactionForm from "../../../components/FinanceTransactionForm";

export default function CreateTransaction() {
  return (
    <FinanceTransactionForm
      mode="create"
      pageTitle="Add Transaction"
      pageSubtitle="Record an income or expense entry with category, account, currency, and optional receipt."
      backRoute="/finance/all-transactions"
    />
  );
}

