import { useParams } from "react-router-dom";
import FinanceTransactionDetailView from "../../../components/FinanceTransactionDetailView";
import { parsePositiveRecordId } from "../../../lib/financeApi";

export default function ViewExpense() {
  const { txId } = useParams();
  return (
    <FinanceTransactionDetailView
      transactionId={parsePositiveRecordId(txId)}
      backRoute="/finance/expense-management"
      backLabel="Back to Expense Management"
      editRoutePrefix="/finance/expense-management"
      pageTitle="Expense Details"
    />
  );
}

