import FinanceTransactionsWorkspace from "../../../components/FinanceTransactionsWorkspace";
import TransactionSummary from "./TransactionSummary";

export default function AllTransactions() {
  return (
    <FinanceTransactionsWorkspace
      pageTitle="All Transactions"
      pageSubtitle="Unified ledger of all active income, expenses, and internal account transfers."
      createRoute="/finance/all-transactions/create"
      createLabel="Add Transaction"
      detailRoutePrefix="/finance/all-transactions"
      renderSummary={summary => <TransactionSummary summary={summary} />}
    />
  );
}
