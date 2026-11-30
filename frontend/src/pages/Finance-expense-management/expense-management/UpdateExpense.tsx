import { useParams } from "react-router-dom";
import FinanceTransactionForm from "../../../components/FinanceTransactionForm";
import { parsePositiveRecordId } from "../../../lib/financeApi";

export default function UpdateExpense() {
  const { txId } = useParams();
  return (
    <FinanceTransactionForm
      mode="edit"
      fixedType="expense"
      transactionId={parsePositiveRecordId(txId)}
      pageTitle="Update Expense"
      pageSubtitle="Edit expense details, receipt attachment, or linked task."
      backRoute="/finance/expense-management"
    />
  );
}

