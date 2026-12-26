import {
  type JapanAddress,
  type JapanAddressDataSource,
  type Page,
  formatJapanPostalCode,
  useJapanPostalCode as useRootPostalCode,
} from "@cp949/japanpost-react";
import {
  type JapanAddressDataSource as ClientDataSource,
  type UseJapanPostalCodeResult,
  useJapanPostalCode as useClientPostalCode,
} from "@cp949/japanpost-react/client";

const emptyPage: Page<JapanAddress> = {
  elements: [],
  totalElements: 0,
  pageNumber: 0,
  rowsPerPage: 100,
};

const dataSource: JapanAddressDataSource & ClientDataSource = {
  lookupPostalCode: async () => emptyPage,
  searchAddress: async () => emptyPage,
};

export function Consumer() {
  const rootResult: UseJapanPostalCodeResult = useRootPostalCode({
    dataSource,
  });
  const clientResult = useClientPostalCode({ dataSource });
  return (
    <output>
      {rootResult.loading || clientResult.loading
        ? "Loading"
        : formatJapanPostalCode("1000001")}
    </output>
  );
}
