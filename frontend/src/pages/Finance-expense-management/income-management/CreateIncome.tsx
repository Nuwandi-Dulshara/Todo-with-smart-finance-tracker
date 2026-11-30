import FinanceTransactionForm from "../../../components/FinanceTransactionForm";

export default function CreateIncome() {
  return (
    <FinanceTransactionForm
      mode="create"
      fixedType="income"
      pageTitle="Add Income"
      pageSubtitle="Record salary, client payments, dividends, or other incoming funds."
      backRoute="/finance/income-management"
    />
  );
}

