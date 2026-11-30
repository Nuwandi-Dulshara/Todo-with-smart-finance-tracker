import FinanceTransactionsWorkspace from "../../../components/FinanceTransactionsWorkspace";
import IncomeSummary from "./IncomeSummary";

export default function IncomeManagement() {
  return (
    <FinanceTransactionsWorkspace
      fixedType="income"
      pageTitle="Income Management"
      pageSubtitle="Track revenue streams, salary deposits, payer sources, and monthly income trends."
      createRoute="/finance/income-management/create"
      createLabel="Add Income"
      detailRoutePrefix="/finance/income-management"
      renderSummary={summary => <IncomeSummary summary={summary} />}
      showCharts
    />
  );
}
