import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { useSnackbar } from "../../helper/hooks";
import { useLocation } from "react-router-dom";
import {
  GET_REFUND_BENEFICIARIES,
  GET_REFUND_MODES,
} from "../../queries/refundQuery";
import { GET_SHIPMENT_DETAILS } from "../../queries/shipmentQuery";

const useRefundManagement = (fpi, { enabled = true } = {}) => {
  const { showSnackbar } = useSnackbar();
  const [refundOptions, setRefundOptions] = useState([]);
  const [isRefundConfigEnable, setIsRefundConfigEnable] = useState(false);
  const [isRefundModesLoading, setIsRefundModesLoading] = useState(false);
  const [isRefundModesResolved, setIsRefundModesResolved] = useState(false);
  const [refundBreakupSummary, setRefundBreakupSummary] = useState([]);
  const [upiSuggestionList, setUpiSuggestionList] = useState(null);
  const [shipmentDetails, setShipmentDetails] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [refundBeneficiaries, setRefundBeneficiaries] = useState(null);
  const params = useParams();
  const location = useLocation();

  const includesIgnoreCase = (str = "", keyword = "") =>
    str?.toLowerCase()?.includes(keyword?.toLowerCase());

  const fetchRefundModes = async (quantity = null, nextState = null) => {
    const url = window.location.href;
    let match = url.match(/update\/(\d+)\/(return|cancel)/);
    let shipmentId = match?.[1];
    const updateType = match?.[2];

    if (!shipmentId) {
      match = url.match(/\/shipment\/(\d+)/);
      shipmentId = match?.[1];
    }

    const urlParams = new URLSearchParams(window.location.search);
    const selectedBagIds = (urlParams.get("selectedBagIds") || "")
      .split(",")
      .filter(Boolean);
    const selectedBagId = urlParams.get("selectedBagId")?.split(",")?.[0];
    const bagId = Number(selectedBagId);
    const bags = shipmentDetails?.bags || [];
    const selectedBag = bags.find((item) => item?.id === bagId);
    const bundleGroupId = selectedBag?.bundle_details?.bundle_group_id;
    const allowPartialReturn =
      selectedBag?.bundle_details?.return_config?.allow_partial_return;
    const isCancellation =
      params?.type === "cancel" || location.pathname.includes("/cancel");
    const shouldIncludeFullBundle =
      bundleGroupId && (isCancellation || allowPartialReturn === false);
    let selectedBags = [];
    if (selectedBagIds.length > 1) {
      const selectedBagIdSet = new Set(selectedBagIds.map(String));
      const selectedBagRecords = bags.filter((bag) =>
        selectedBagIdSet.has(String(bag?.id))
      );
      const selectedBundleIds = new Set(
        selectedBagRecords
          .map((bag) => bag?.bundle_details?.bundle_group_id)
          .filter(Boolean)
      );
      selectedBags = bags.filter(
        (bag) =>
          selectedBagIdSet.has(String(bag?.id)) ||
          selectedBundleIds.has(bag?.bundle_details?.bundle_group_id)
      );
    } else if (shouldIncludeFullBundle) {
      selectedBags = bags.filter(
        (bag) => bag?.bundle_details?.bundle_group_id === bundleGroupId
      );
    } else if (selectedBag) {
      selectedBags = [selectedBag];
    }
    const lineNumbers = selectedBags.map((bag) => {
      let bagQuantity = bag.quantity;
      if (
        selectedBagIds.length <= 1 &&
        !shouldIncludeFullBundle &&
        quantity !== null
      ) {
        bagQuantity = quantity;
      }
      return {
        line_number: bag.line_number,
        quantity: bagQuantity,
      };
    });
    let resolvedNextState = nextState;
    if (!resolvedNextState && updateType === "cancel") {
      resolvedNextState = "cancelled_customer";
    } else if (!resolvedNextState && updateType === "return") {
      resolvedNextState = "return_initiated";
    }
    if (!shipmentId) {
      showSnackbar("Shipment ID is missing", "error");
      return;
    }
    setIsLoading(true);
    setIsRefundModesLoading(true);
    setIsRefundModesResolved(false);
    try {
      const res = await fpi.executeGQL(GET_REFUND_MODES, {
        shipmentId,
        lineNumbers,
        nextState: resolvedNextState,
      });

      const { data } = res;
      if (data?.getRefundModesWithPriceBreakUp?.refund_options) {
        setRefundOptions(data.getRefundModesWithPriceBreakUp.refund_options);
        setIsRefundConfigEnable(
          data?.getRefundModesWithPriceBreakUp?.is_refund_config_enabled
        );
        setRefundBreakupSummary(data?.getRefundModesWithPriceBreakUp);
        const upiOption =
          data?.getRefundModesWithPriceBreakUp?.refund_options?.find((item) =>
            includesIgnoreCase(item.display_name, "upi")
          );
        const upiSuggestionList = upiOption?.suggested_list || [];
        setUpiSuggestionList(upiSuggestionList);
      } else {
        showSnackbar("No refund options available", "error");
      }
    } catch (error) {
      showSnackbar("Failed to fetch refund options", "error");
      setRefundOptions([]);
    } finally {
      setIsLoading(false);
      setIsRefundModesLoading(false);
      setIsRefundModesResolved(true);
    }
  };

  const FetchGetRefundBeneficiaries = async (orderId, shipmentId) => {
    setIsLoading(true);
    try {
      const variables = {
        orderId,
        shipmentId,
      };

      const res = await fpi.executeGQL(GET_REFUND_BENEFICIARIES, variables);
      const { data } = res;
      const beneficiariesData = data?.refund?.order_user_beneficiaries;
      setRefundBeneficiaries(beneficiariesData);
    } catch (error) {
      showSnackbar(
        t("resource.refund_order.failed_to_fetch_refund_options"),
        "error"
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setIsLoading(true);
    try {
      const values = {
        shipmentId: params.shipmentId || "",
      };

      fpi
        .executeGQL(GET_SHIPMENT_DETAILS, values)
        .then((res) => {
          if (res?.data?.shipment) {
            const data = res?.data?.shipment?.detail;
            setShipmentDetails(data);
          }
        })
        .finally(() => {
          setIsLoading(false);
        });
    } catch (error) {
      setIsLoading(false);
    }
  }, [location.search]);

  useEffect(() => {
    if (!enabled) return;
    if (shipmentDetails?.order_id && shipmentDetails?.shipment_id) {
      // Intentional: the quantity selector on the shipment-update page defaults to 1
      // (updatedQty in profile-shipment-update-page.jsx), so the initial breakup must
      // also be for quantity 1 to match the UI. Any quantity change immediately
      // refetches via fetchRefundModes(qty). On the refund-order page there is no
      // selectedBagId in the URL, so lineNumbers is empty and this argument is a no-op.
      fetchRefundModes(1);
      FetchGetRefundBeneficiaries(
        shipmentDetails.order_id,
        shipmentDetails.shipment_id
      );
    }
  }, [shipmentDetails, enabled]);

  return {
    refundOptions,
    refundBreakupSummary,
    isLoading,
    refundBeneficiaries,
    FetchGetRefundBeneficiaries,
    upiSuggestionList,
    isRefundConfigEnable,
    isRefundModesLoading,
    isRefundModesResolved,
    fetchRefundModes,
  };
};

export default useRefundManagement;
