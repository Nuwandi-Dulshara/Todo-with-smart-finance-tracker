import { useParams } from "react-router-dom";
import FinanceTransactionForm from "../../../components/FinanceTransactionForm";
import { parsePositiveRecordId } from "../../../lib/financeApi";

export default function UpdateIncome() {
  const { txId } = useParams();
  return (
    <FinanceTransactionForm
      mode="edit"
      fixedType="income"
      transactionId={parsePositiveRecordId(txId)}
      pageTitle="Update Income"
      pageSubtitle="Modify income details and synchronize your account balance."
      backRoute="/finance/income-management"
    />
  );
}

