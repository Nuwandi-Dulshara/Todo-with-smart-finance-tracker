import { useParams } from "react-router-dom";
import FinanceTransactionDetailView from "../../../components/FinanceTransactionDetailView";
import { parsePositiveRecordId } from "../../../lib/financeApi";

export default function ViewAchievedTransaction() {
  const { txId } = useParams();
  return (
    <FinanceTransactionDetailView
      transactionId={parsePositiveRecordId(txId)}
      backRoute="/finance/archived-transactions"
      backLabel="Back to Achieved Transactions"
      editRoutePrefix="/finance/all-transactions"
      pageTitle="Achieved Transaction Details"
    />
  );
}

