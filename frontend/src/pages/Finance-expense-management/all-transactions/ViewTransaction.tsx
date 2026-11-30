import { useParams } from "react-router-dom";
import FinanceTransactionDetailView from "../../../components/FinanceTransactionDetailView";
import { parsePositiveRecordId } from "../../../lib/financeApi";

export default function ViewTransaction() {
  const { txId } = useParams();
  return (
    <FinanceTransactionDetailView
      transactionId={parsePositiveRecordId(txId)}
      backRoute="/finance/all-transactions"
      backLabel="Back to All Transactions"
      editRoutePrefix="/finance/all-transactions"
      pageTitle="Transaction Details"
    />
  );
}

