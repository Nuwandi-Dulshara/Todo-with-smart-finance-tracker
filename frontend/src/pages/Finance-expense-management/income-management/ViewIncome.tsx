import { useParams } from "react-router-dom";
import FinanceTransactionDetailView from "../../../components/FinanceTransactionDetailView";
import { parsePositiveRecordId } from "../../../lib/financeApi";

export default function ViewIncome() {
  const { txId } = useParams();
  return (
    <FinanceTransactionDetailView
      transactionId={parsePositiveRecordId(txId)}
      backRoute="/finance/income-management"
      backLabel="Back to Income Management"
      editRoutePrefix="/finance/income-management"
      pageTitle="Income Details"
    />
  );
}

