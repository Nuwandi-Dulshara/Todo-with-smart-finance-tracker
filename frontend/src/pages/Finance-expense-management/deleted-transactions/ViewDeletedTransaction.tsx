import { useParams } from "react-router-dom";
import FinanceTransactionDetailView from "../../../components/FinanceTransactionDetailView";
import { parsePositiveRecordId } from "../../../lib/financeApi";

export default function ViewDeletedTransaction() {
  const { txId } = useParams();
  return (
    <FinanceTransactionDetailView
      transactionId={parsePositiveRecordId(txId)}
      backRoute="/finance/deleted-transactions"
      backLabel="Back to Deleted Transactions"
      editRoutePrefix="/finance/all-transactions"
      pageTitle="Deleted Transaction Details"
    />
  );
}

