import { useParams } from "react-router-dom";
import FinanceTransactionForm from "../../../components/FinanceTransactionForm";
import { parsePositiveRecordId } from "../../../lib/financeApi";

export default function UpdateTransaction() {
  const { txId } = useParams();
  return (
    <FinanceTransactionForm
      mode="edit"
      transactionId={parsePositiveRecordId(txId)}
      pageTitle="Update Transaction"
      pageSubtitle="Modify transaction details while maintaining an immutable audit trail."
      backRoute="/finance/all-transactions"
    />
  );
}

