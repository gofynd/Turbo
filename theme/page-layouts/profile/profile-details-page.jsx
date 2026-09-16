import React, { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  useGlobalStore,
  useGlobalTranslation,
  useNavigate,
} from "fdk-core/utils";
import {
  useAccounts,
  useGoogleMapConfig,
  useSnackbar,
} from "../../helper/hooks";
import { USER_DATA_QUERY } from "../../queries/libQuery";
import useInternational from "../../components/header/useInternational";
import ProfileDetailsForm from "../../components/profile/profile-details-form";
import { getAddressFromComponents } from "../../helper/utils";
import AddPhoneModal from "@gofynd/theme-template/pages/profile/components/add-phone-modal/add-phone-modal";
import "@gofynd/theme-template/pages/profile/components/add-phone-modal/add-phone-modal.css";

function ProfileDetailsPage({ fpi, title, typographyStyle }) {
  const { t } = useGlobalTranslation("translation");
  const navigate = useNavigate();
  const location = useLocation();
  const [isLoading, setIsLoading] = useState(false);
  const [browserGeoCountryCode, setBrowserGeoCountryCode] = useState("");
  const [showMobileOtpModal, setShowMobileOtpModal] = useState(false);
  const [pendingUpdateData, setPendingUpdateData] = useState(null);
  const [pendingPhoneData, setPendingPhoneData] = useState(null);
  const [mobileOtpData, setMobileOtpData] = useState(null);
  const [syncedMobileNumber, setSyncedMobileNumber] = useState(null);
  const userDataStore = useGlobalStore(fpi.getters.USER_DATA);
  const { mapApiKey } = useGoogleMapConfig({ fpi });
  const { countryDetails, fetchCountrieDetails } = useInternational({ fpi });
  const { first_name, last_name, gender, user, emails, phone_numbers, dob } =
    userDataStore || {};

  const userInfo = useMemo(() => user || userDataStore, [user, userDataStore]);

  const primaryEmail = useMemo(
    () =>
      emails?.find((e) => e.primary) ||
      userInfo?.emails?.find((e) => e.primary),
    [emails, userInfo]
  );

  const primaryPhone = useMemo(
    () =>
      phone_numbers?.find((p) => p.primary) ||
      userInfo?.phone_numbers?.find((p) => p.primary),
    [phone_numbers, userInfo]
  );

  useEffect(() => {
    if (
      primaryPhone?.country_code ||
      countryDetails?.phone_code ||
      browserGeoCountryCode ||
      !navigator?.geolocation ||
      !mapApiKey
    ) {
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const response = await fetch(
            `https://maps.googleapis.com/maps/api/geocode/json?latlng=${position.coords.latitude},${position.coords.longitude}&key=${mapApiKey}`
          );
          const data = await response.json();
          const addressComponents = data?.results?.[0]?.address_components;
          if (!addressComponents?.length) return;

          const address = getAddressFromComponents(addressComponents);
          const countryIsoCode = address?.country_iso_code;
          if (!countryIsoCode) return;

          const countryResponse = await fetchCountrieDetails(
            { countryIsoCode },
            { skipStoreUpdate: true }
          );
          const phoneCode =
            countryResponse?.data?.country?.phone_code
              ?.toString()
              .replace("+", "") || "";
          if (phoneCode) {
            setBrowserGeoCountryCode(phoneCode);
          }
        } catch (error) {
          // Browser geolocation is a best-effort fallback only.
        }
      },
      () => {}
    );
  }, [
    primaryPhone?.country_code,
    countryDetails?.phone_code,
    browserGeoCountryCode,
    mapApiKey,
    fetchCountrieDetails,
  ]);

  const defaultPhoneCountryCode = useMemo(
    () =>
      countryDetails?.phone_code?.toString().replace("+", "") ||
      browserGeoCountryCode ||
      "91",
    [countryDetails?.phone_code, browserGeoCountryCode]
  );

  const userData = useMemo(
    () => ({
      firstName: first_name ?? userInfo?.first_name ?? "",
      lastName: last_name ?? userInfo?.last_name ?? "",
      gender: gender ?? userInfo?.gender ?? "male",
      email: primaryEmail?.email ?? "",
      mobileNumber: primaryPhone
        ? {
            countryCode: primaryPhone.country_code || "91",
            mobile: primaryPhone.phone || "",
            isValidNumber: true,
          }
        : {
            countryCode: defaultPhoneCountryCode,
            mobile: "",
            isValidNumber: false,
          },
      dob: dob ?? userInfo?.dob ?? "",
      emails: emails ?? userInfo?.emails ?? [],
      phoneNumbers: phone_numbers ?? userInfo?.phone_numbers ?? [],
    }),
    [
      first_name,
      last_name,
      gender,
      userInfo,
      primaryEmail,
      primaryPhone,
      defaultPhoneCountryCode,
      dob,
      emails,
      phone_numbers,
    ]
  );

  const { updateProfile, sendOtpMobile, verifyMobileOtp, resendOtp } =
    useAccounts({ fpi });
  const { showSnackbar } = useSnackbar();

  const clearMobileVerificationFlow = () => {
    setShowMobileOtpModal(false);
    setPendingUpdateData(null);
    setPendingPhoneData(null);
    setMobileOtpData(null);
    // Clear the synced value so a cancelled OTP flow can't replay its stale
    // number into the form later (the sync effect re-runs on countryCode change).
    setSyncedMobileNumber(null);
  };

  const normalizePhoneData = (phoneData) => ({
    countryCode:
      phoneData?.countryCode?.toString().replace("+", "") ||
      phoneData?.country_code?.toString().replace("+", "") ||
      defaultPhoneCountryCode,
    mobile: phoneData?.mobile?.toString().trim() || "",
    isValidNumber: phoneData?.isValidNumber ?? Boolean(phoneData?.mobile),
  });

  const handleMobileOtpPhoneChange = (phoneData) => {
    const nextPhoneData = normalizePhoneData(phoneData);

    setSyncedMobileNumber(nextPhoneData);
    setPendingPhoneData(nextPhoneData);
    setPendingUpdateData((currentData) =>
      currentData
        ? {
            ...currentData,
            phone: {
              countryCode: nextPhoneData.countryCode,
              mobile: nextPhoneData.mobile,
            },
          }
        : currentData
    );
  };

  const handleUpdateProfileResponse = async (res) => {
    // Safely handle the response
    try {
      // Handle verification requirements from the response
      // Check explicitly for true values since response may have null values
      if (res) {
        const {
          verify_mobile_otp: verifyMobileOtpRequired,
          verify_email_otp: verifyEmailOtp,
          verify_email_link: verifyEmailLink,
          email: responseEmail,
        } = res;

        // Handle email verification link (explicitly check for true)
        if (verifyEmailLink === true && responseEmail) {
          const queryParams = new URLSearchParams(location.search);
          queryParams.set("email", responseEmail);
          const queryString = queryParams?.toString()
            ? `?${queryParams.toString()}`
            : "";
          navigate(`/auth/verify-email-link${queryString}`);
          return;
        }

        // Handle mobile or email OTP verification (explicitly check for true)
        if (verifyMobileOtpRequired === true || verifyEmailOtp === true) {
          // If verification is required, show message and stay on page
          // The user can verify through the profile section
          showSnackbar(
            t("resource.common.verification_required") ||
              "Verification required. Please verify your email/mobile.",
            "info",
            "top-center"
          );
          // Don't navigate away - let user complete verification on profile page
          return;
        }
      }

      // Refresh user data in the store after successful update
      // This ensures the component has the latest data and doesn't go blank
      try {
        await fpi.executeGQL(USER_DATA_QUERY);
      } catch (refreshError) {
        // If refresh fails, log but don't block the success message
        // The store might update automatically via the mutation response
      }

      // Show success message and remain on the edit profile page
      // This works for mobile, tablet, and desktop
      showSnackbar(t("resource.common.updated_success"), "success");
    } catch (responseError) {
      // Handle any errors in response processing
      // Still show success if the update itself succeeded
      showSnackbar(t("resource.common.updated_success"), "success");
    }
  };

  const submitProfileUpdate = async (updateData) => {
    const res = await updateProfile(updateData, {
      preserveAuthState: true,
      refreshUserData: false,
    });
    await handleUpdateProfileResponse(res);
  };

  const shouldVerifyMobileBeforeUpdate = (phoneData) => {
    const mobile = phoneData?.mobile?.trim();
    if (!mobile) return false;

    const submittedCountryCode = phoneData?.countryCode
      ?.toString()
      .replace("+", "");
    const existingMobile = primaryPhone?.phone?.toString().trim() || "";
    const existingCountryCode =
      primaryPhone?.country_code?.toString().replace("+", "") || "";

    return (
      mobile !== existingMobile || submittedCountryCode !== existingCountryCode
    );
  };

  const handleSave = async ({
    firstName,
    lastName,
    gender,
    mobileNumber,
    email,
    dob,
  }) => {
    setIsLoading(true);
    try {
      let phoneData = {};
      if (mobileNumber) {
        if (typeof mobileNumber === "object") {
          phoneData = {
            countryCode: mobileNumber.countryCode?.toString(),
            mobile: mobileNumber.mobile?.trim(),
          };
        } else {
          const phoneMatch = mobileNumber.match(/^\+?(\d+)\s*(.+)$/);
          if (phoneMatch) {
            phoneData = {
              countryCode: phoneMatch[1],
              mobile: phoneMatch[2].trim(),
            };
          } else {
            phoneData = {
              countryCode: primaryPhone?.country_code || "91",
              mobile: mobileNumber.trim(),
            };
          }
        }
      }

      const updateData = {
        firstName,
        lastName,
        gender,
      };

      // Add dob if provided (check for non-empty string or valid value)
      if (dob !== null && dob !== undefined && dob !== "") {
        updateData.dob = dob;
      }

      // Add email if provided
      if (email) {
        updateData.email = email;
      }

      // Add phone if provided
      if (phoneData.countryCode && phoneData.mobile) {
        updateData.phone = phoneData;
      }

      if (phoneData.countryCode && shouldVerifyMobileBeforeUpdate(phoneData)) {
        const otpData = await sendOtpMobile(phoneData);
        const nextPendingPhoneData = normalizePhoneData({
          ...phoneData,
          isValidNumber: mobileNumber?.isValidNumber ?? true,
        });

        setSyncedMobileNumber(nextPendingPhoneData);
        setPendingPhoneData(nextPendingPhoneData);
        setPendingUpdateData(updateData);
        setMobileOtpData(otpData);
        setShowMobileOtpModal(true);
        showSnackbar(
          `${t("resource.profile.otp_sent_mobile")} ${phoneData.mobile}`,
          "success"
        );
        return;
      }

      await submitProfileUpdate(updateData);
    } catch (error) {
      showSnackbar(
        error?.message ||
          t("resource.common.error_message") ||
          "Failed to update profile",
        "error"
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyMobileAndSave = async (otpDetails) => {
    try {
      setIsLoading(true);
      if (!pendingUpdateData) {
        throw new Error(t("resource.common.error_message"));
      }
      await verifyMobileOtp(otpDetails);
      // otpDetails.phone is always camelCase: AddPhoneModal builds it from its
      // own react-hook-form state ({ mobile, countryCode, isValidNumber }) — it's
      // never an API response object. Snake_case only exists in otpData (send-OTP
      // response), which isn't passed as phone. The fallback pendingPhoneData is
      // normalizePhoneData(...) output, also camelCase. normalizePhoneData's
      // dual-shape support exists for store/API-sourced phone records
      // (primaryPhone.country_code), not this modal callback, so countryCode is
      // always defined here.
      const verifiedPhone = otpDetails?.phone || pendingPhoneData;
      await submitProfileUpdate({
        ...pendingUpdateData,
        phone: {
          countryCode: verifiedPhone?.countryCode?.toString(),
          mobile: verifiedPhone?.mobile?.trim(),
        },
      });
    } catch (error) {
      showSnackbar(
        error?.message ||
          t("resource.common.error_message") ||
          "Failed to verify mobile number",
        "error"
      );
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      <ProfileDetailsForm
        userData={userData}
        onSave={handleSave}
        isLoading={isLoading}
      title={title}
      typographyStyle={typographyStyle}
        countryCode={defaultPhoneCountryCode}
        syncedMobileNumber={syncedMobileNumber}
      />
      {showMobileOtpModal && (
        <AddPhoneModal
          sendOtpMobile={sendOtpMobile}
          resendOtp={resendOtp}
          verifyMobileOtp={handleVerifyMobileAndSave}
          isOpen={showMobileOtpModal}
          countryCode={pendingPhoneData?.countryCode || defaultPhoneCountryCode}
          initialPhone={pendingPhoneData}
          initialOtpData={mobileOtpData}
          allowInitialPhoneEdit
          onPhoneChange={handleMobileOtpPhoneChange}
          onClose={clearMobileVerificationFlow}
        />
      )}
    </>
  );
}

export default ProfileDetailsPage;
