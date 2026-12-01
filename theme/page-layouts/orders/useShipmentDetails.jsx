import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import {
  GET_SHIPMENT_DETAILS,
  SHIPMENT_REASONS,
  SHIPMENT_INVOICE,
  UPDATE_SHIPMENT_STATUS,
  UPDATE_DEFAULT_BENEFICIARY,
} from "../../queries/shipmentQuery";
import { ORDER_BY_ID } from "../../queries/ordersQuery";
import { useSnackbar } from "../../helper/hooks";
import { useNavigate, useGlobalTranslation } from "fdk-core/utils";

const useShipmentDetails = (fpi) => {
  const { t } = useGlobalTranslation("translation");
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const { showSnackbar } = useSnackbar();
  const [shipmentDetails, setShipmentDetails] = useState({});
  const [invoiceDetails, setInvoiceDetails] = useState({});
  const [reasonsList, setReasonsList] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [attempts, setAttempts] = useState(0);
  const [showPolling, setShowPolling] = useState(false);
  // True while a cancel/return update (incl. read-DB polling) is in flight.
  // Pauses the 2s auto-fetch, which would otherwise turn the loader off mid-update
  // and re-show the update page with its confirm modal still open.
  const isUpdatingRef = useRef(false);
  // False once the page using this hook unmounts (e.g. user navigates away while
  // the cancel is syncing), so polling stops and we don't redirect them.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchShipmentDetails = useCallback(() => {
    if (isUpdatingRef.current) return Promise.resolve();
    const values = {
      shipmentId: params.shipmentId || "",
    };

    return fpi
      .executeGQL(GET_SHIPMENT_DETAILS, values)
      .then((res) => {
        if (res?.data?.shipment?.detail) {
          const data = res?.data?.shipment?.detail;
          setShipmentDetails(data);
          setShowPolling(false);
          setIsLoading(false);
          setAttempts(0);

          // Check if we're on a cancel page and shipment is already cancelled
          const isCancelPage = location.pathname.includes("/cancel");
          if (isCancelPage && !data?.can_cancel && data?.shipment_id) {
            // Redirect to the shipment details page if already cancelled
            navigate(`/profile/orders/shipment/${data.shipment_id}`);
          }
        } else {
          setAttempts((prev) => {
            const newAttempts = prev + 1;
            if (newAttempts >= 5) {
              setIsLoading(false);
              setShowPolling(true);
            }
            return newAttempts;
          });
        }
      })
      .catch((error) => {
        // eslint-disable-next-line no-console
        console.log({ error });
        setAttempts((prev) => {
          const newAttempts = prev + 1;
          if (newAttempts >= 5) {
            setIsLoading(false);
            setShowPolling(true);
          }
          return newAttempts;
        });
      });
  }, [params.shipmentId, fpi, location.pathname, navigate]);

  useEffect(() => {
    // Reset state when shipmentId or location.search changes
    if (params.shipmentId) {
      setShipmentDetails({});
      setAttempts(0);
      setShowPolling(false);
      setIsLoading(true);
    }
  }, [params.shipmentId, location.search]);

  useEffect(() => {
    if (params.shipmentId && isLoading) {
      let timeoutId;
      if (attempts < 5) {
        timeoutId = setTimeout(() => {
          fetchShipmentDetails();
        }, 2000);
      } else {
        setShowPolling(true);
        setIsLoading(false);
      }
      return () => {
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
      };
    }
  }, [
    params.shipmentId,
    location.search,
    isLoading,
    attempts,
    fetchShipmentDetails,
  ]);

  function getBagReasons(bagObj) {
    setIsLoading(true);
    try {
      fpi
        .executeGQL(SHIPMENT_REASONS, bagObj)
        .then((res) => {
          if (res?.data?.shipment) {
            const shipment = res?.data?.shipment;
            const data = bagObj?.useShipmentReasons
              ? {
                  success: true,
                  reasons: (shipment?.shipment_reasons?.reasons || []).map(
                    (reason) => ({
                      id: reason.reason_id,
                      display_name: reason.reason_text,
                      qc_type: [],
                      meta: {
                        show_text_area: reason.show_text_area,
                        remark_required: false,
                      },
                      reasons: [],
                    })
                  ),
                }
              : shipment?.shipment_bag_reasons;
            setReasonsList(data);
          }
        })
        .finally(() => {
          setIsLoading(false);
        });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.log({ error });
      setIsLoading(false);
    }
  }

  function getInvoice(bagObj) {
    try {
      fpi.executeGQL(SHIPMENT_INVOICE, bagObj).then((res) => {
        if (res?.data?.shipment) {
          const data = res?.data?.shipment?.invoice_detail;
          setInvoiceDetails(data);
        }
      });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.log({ error });
    }
  }

  // Polls the order (same read model My Orders uses, bypassing cache) until every
  // cancelled bag sits in a cancelled shipment AND no longer appears in any active
  // shipment (the original shipment is updated in a later sync step). Never blocks
  // longer than maxTries * intervalMs; navigation proceeds either way.
  async function waitForCancellationSync(payload, { intervalMs = 500 } = {}) {
    const cancelledLines = new Set(
      (payload?.products || [])
        .map((product) => String(product?.line_number))
        .filter((line) => line && line !== "undefined")
    );
    if (!payload?.order_id || cancelledLines.size === 0) return false;

    // Stops as soon as the status matches; this is only a safety net so a slow
    // or stuck sync never leaves the user on the loader
    const maxTries = 40;

    for (let attempt = 1; attempt <= maxTries; attempt += 1) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => {
        setTimeout(resolve, intervalMs);
      });
      if (!isMountedRef.current) return false;
      try {
        // eslint-disable-next-line no-await-in-loop
        const res = await fpi.executeGQL(
          ORDER_BY_ID,
          { orderId: payload.order_id },
          { skipCache: true }
        );
        const shipments = res?.data?.order?.shipments || [];
        const pendingLines = new Set(cancelledLines);
        // Cancelled items still listed in a non-cancelled shipment (e.g. the
        // original shipment before its bag list is updated)
        const staleLines = new Set();
        shipments.forEach((shipment) => {
          const status = String(shipment?.shipment_status?.value || "");
          const isCancelled = status.includes("cancel");
          (shipment?.bags || []).forEach((bag) => {
            const line = String(bag?.line_number);
            if (!cancelledLines.has(line)) return;
            if (isCancelled) pendingLines.delete(line);
            else staleLines.add(line);
          });
        });
        if (
          shipments.length > 0 &&
          pendingLines.size === 0 &&
          staleLines.size === 0
        ) {
          return true;
        }
      } catch (error) {
        // ignore and retry
      }
    }
    return false;
  }

  // The update is accepted only on status 200 (also returned for `task: true`)
  const isUpdateSuccessful = (res) =>
    res?.data?.updateShipmentStatus?.statuses?.[0]?.shipments?.[0]?.status ===
    200;

  async function updateShipment(
    payload,
    type,
    refundOptions = [],
    orderId = "",
    isBulkCancellation = false
  ) {
    setIsLoading(true);
    isUpdatingRef.current = true;
    try {
      // First call UPDATE_DEFAULT_BENEFICIARY if beneficiary_id exists
      if (payload.beneficiary_id) {
        try {
          const beneficiaryPayload = {
            setDefaultBeneficiaryRequestInput: {
              beneficiary_id: payload.beneficiary_id,
              order_id: payload.order_id,
              shipment_id: payload.shipmentId,
            },
          };

          const beneficiaryRes = await fpi.executeGQL(
            UPDATE_DEFAULT_BENEFICIARY,
            beneficiaryPayload
          );

          if (beneficiaryRes?.data?.updateDefaultBeneficiary?.success) {
            console.log("Default beneficiary updated successfully");
          } else {
            const errorMessage =
              beneficiaryRes?.errors?.[0]?.message ||
              "Failed to update default beneficiary";
            showSnackbar(errorMessage, "error");
            setIsLoading(false);
            return;
          }
        } catch (beneficiaryError) {
          const errorMessage =
            beneficiaryError?.message || "Failed to update default beneficiary";
          showSnackbar(errorMessage, "error");
          setIsLoading(false);
          return;
        }
      }

      // Proceed with UPDATE_SHIPMENT_STATUS only if beneficiary update succeeded or no beneficiary to update
      const res = await fpi.executeGQL(UPDATE_SHIPMENT_STATUS, payload);
      if (isUpdateSuccessful(res)) {
        const newShipmentId =
          res?.data?.updateShipmentStatus?.statuses[0]?.shipments[0]
            ?.final_state?.shipment_id;

        if (type === "return") {
          if (newShipmentId) {
            setTimeout(() => {
              setIsLoading(false);
              navigate(`/return/order/${orderId}/shipment/${newShipmentId}`);
            }, 1000);
          }
          showSnackbar(t("resource.order.return_accepted"), "success");
        }

        if (type === "cancel") {
          // Drop SWR-cached order/shipment reads so the next page fetches fresh data
          fpi.clearCache?.();
          if (isBulkCancellation) {
            // Read DB syncs asynchronously after status-internal update; wait until
            // the original shipment reflects the cancellation before navigating
            const isSynced = await waitForCancellationSync(payload);
            // User already left the page during polling; don't pull them back
            if (!isMountedRef.current) return true;
            
            showSnackbar(
              isSynced
                ? "order cancelled"
                : "Cancellation in progress. It may take a moment to show in your orders.",
              "success"
            );
            // Keep the loader on while leaving; turning it off here re-renders the
            // update page for a moment with the confirm modal still open
            navigate("/profile/orders");
          } else {
            showSnackbar("order cancelled", "success");
            setTimeout(() => {
              setIsLoading(false);
              navigate(
                `/profile/orders/shipment/${newShipmentId || payload.shipmentId}`
              );
            }, 1000);
          }
        }
        return true;
      }
      setIsLoading(false);
      return false;
    } catch (error) {
      setIsLoading(false);
      console.log({ error });
      return false;
    } finally {
      isUpdatingRef.current = false;
    }
  }

  const refetchShipmentDetails = async () => {
    setIsLoading(true);
    try {
      const values = {
        shipmentId: params.shipmentId,
      };
      const res = await fpi.executeGQL(GET_SHIPMENT_DETAILS, values);
      if (res?.data?.shipment) {
        const data = res?.data?.shipment?.detail;
        setShipmentDetails({ ...data });
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.log({ error });
    } finally {
      setIsLoading(false);
    }
  };

  return {
    isLoading,
    shipmentDetails,
    invoiceDetails,
    reasonsList,
    getBagReasons,
    getInvoice,
    updateShipment,
    refetchShipmentDetails,
    refetch: fetchShipmentDetails,
    showPolling,
  };
};

export default useShipmentDetails;
