import React, { useEffect, useMemo } from "react";
import { useForm, Controller } from "react-hook-form";
import { useGlobalTranslation } from "fdk-core/utils";
import FyInput from "@gofynd/theme-template/components/core/fy-input/fy-input";
import "@gofynd/theme-template/components/core/fy-input/fy-input.css";
import FyButton from "@gofynd/theme-template/components/core/fy-button/fy-button";
import "@gofynd/theme-template/components/core/fy-button/fy-button.css";
import FyDatePicker from "@gofynd/theme-template/components/date-picker/fy-date-picker/fy-date-picker";
import "@gofynd/theme-template/components/date-picker/fy-date-picker/fy-date-picker.css";
import styles from "./profile-details-form.less";
import ProfileMobileNumberInput from "./profile-mobile-number-input";
import RadioIcon from "../../assets/images/radio";
import {
  convertISOToDDMMYYYY,
  convertDDMMYYYYToISO,
  validateName,
} from "../../helper/utils";

const parseMobileNumber = (mobileNumber, fallbackCountryCode = "91") => {
  const normalizedFallbackCountryCode =
    fallbackCountryCode?.toString().replace("+", "") || "91";

  if (!mobileNumber) {
    return {
      countryCode: normalizedFallbackCountryCode,
      mobile: "",
      isValidNumber: false,
    };
  }

  if (typeof mobileNumber === "object") {
    return {
      countryCode:
        mobileNumber.countryCode?.toString().replace("+", "") ||
        mobileNumber.country_code?.toString().replace("+", "") ||
        normalizedFallbackCountryCode,
      mobile:
        mobileNumber.mobile?.toString() || mobileNumber.phone?.toString() || "",
      isValidNumber: mobileNumber.isValidNumber ?? true,
    };
  }

  const phoneMatch = mobileNumber.toString().match(/^\+?(\d+)\s*(.+)$/);
  if (phoneMatch) {
    return {
      countryCode: phoneMatch[1],
      mobile: phoneMatch[2].trim(),
      isValidNumber: true,
    };
  }

  return {
    countryCode: normalizedFallbackCountryCode,
    mobile: mobileNumber.toString().trim(),
    isValidNumber: true,
  };
};

function ProfileDetailsForm({
  userData,
  onSave,
  isLoading,
  countryCode = "91",
  syncedMobileNumber = null,
  title = "My Profile",
  typographyStyle,
}) {
  const { t } = useGlobalTranslation("translation");

  // Check if email and phone are verified
  const isEmailVerified = useMemo(() => {
    const emailsList = userData?.emails || userData?.email_list || [];
    const primaryEmail = emailsList.find((e) => e.primary) || {};
    const verified = primaryEmail?.verified || false;
    // If email exists, treat as verified (can't edit)
    return verified;
  }, [userData?.emails, userData?.email_list, userData?.email]);

  const isPhoneVerified = useMemo(() => {
    const phonesList = userData?.phoneNumbers || userData?.phone_numbers || [];
    const primaryPhone = phonesList.find((p) => p.primary) || {};
    const verified = primaryPhone?.verified || false;
    // If mobile number exists, treat as verified (can't edit)
    return verified;
  }, [userData?.phoneNumbers, userData?.phone_numbers, userData?.mobileNumber]);

  // Upper bound: must be at least 18 years old
  const maxAllowedDate = useMemo(() => {
    const date = new Date();
    date.setFullYear(date.getFullYear() - 18);
    return `${String(date.getDate()).padStart(2, "0")}-${String(
      date.getMonth() + 1
    ).padStart(2, "0")}-${date.getFullYear()}`;
  }, []);

  // Lower bound: not older than 100 years
  const minAllowedDate = useMemo(() => {
    const date = new Date();
    date.setFullYear(date.getFullYear() - 100);
    return `${String(date.getDate()).padStart(2, "0")}-${String(
      date.getMonth() + 1
    ).padStart(2, "0")}-${date.getFullYear()}`;
  }, []);

  // Validation function to check if user age is between 18 and 100 years
  const validateAge = (dobValue) => {
    if (!dobValue || typeof dobValue !== "string" || !dobValue.trim()) {
      return true; // Allow empty DOB, only validate if provided
    }

    if (!dobValue.match(/^\d{2}-\d{2}-\d{4}$/)) {
      return true; // Format validation handled elsewhere
    }

    const [day, month, year] = dobValue.split("-").map(Number);
    const dobDate = new Date(year, month - 1, day);
    const today = new Date();

    const minDate = new Date(
      today.getFullYear() - 100,
      today.getMonth(),
      today.getDate()
    );
    const maxDate = new Date(
      today.getFullYear() - 18,
      today.getMonth(),
      today.getDate()
    );

    if (dobDate > maxDate) {
      return "You must be at least 18 years old";
    }
    if (dobDate < minDate) {
      return "Age cannot exceed 100 years";
    }
    return true;
  };

  const defaultValues = useMemo(
    () => ({
      firstName: userData?.firstName || "",
      lastName: userData?.lastName || "",
      mobileNumber: parseMobileNumber(userData?.mobileNumber, countryCode),
      email: userData?.email || "",
      gender: userData?.gender || "male",
      dob: userData?.dob ? convertISOToDDMMYYYY(userData.dob) : "",
    }),
    [userData, countryCode]
  );
  // Persisted contact identifiers are read-only in this form by design (email
  // follows the same pattern below). Existing numbers are managed on the profile
  // Phone page (add with OTP / delete / set primary); only users without a saved
  // number can add one here, which triggers OTP verification on save. The country
  // dropdown is disabled alongside to keep the country code consistent with the
  // read-only number.
  const hasExistingMobileNumber = !!defaultValues.mobileNumber?.mobile;

  const {
    handleSubmit,
    control,
    formState: { errors, isDirty },
    reset,
    setValue,
  } = useForm({ defaultValues });

  useEffect(() => {
    reset(defaultValues);
  }, [defaultValues, reset]);

  useEffect(() => {
    if (!syncedMobileNumber) return;

    setValue(
      "mobileNumber",
      parseMobileNumber(syncedMobileNumber, countryCode),
      {
        shouldDirty: true,
        shouldValidate: true,
      }
    );
  }, [countryCode, setValue, syncedMobileNumber]);

  const formatDobValue = (value) => {
    if (typeof value === "string" && value.includes("T")) {
      return convertISOToDDMMYYYY(value) || "";
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      // Extract local date components directly to avoid timezone shift issues
      const day = String(value.getDate()).padStart(2, "0");
      const month = String(value.getMonth() + 1).padStart(2, "0");
      const year = value.getFullYear();
      return `${day}-${month}-${year}`;
    }
    if (typeof value === "string" && value.match(/^\d{2}-\d{2}-\d{4}$/)) {
      return value;
    }
    return "";
  };

  const onSubmit = (data) => {
    if (onSave) {
      const hasDob = typeof data.dob === "string" && data.dob.trim().length > 0;
      const dobValue =
        hasDob && data.dob.match(/^\d{2}-\d{2}-\d{4}$/)
          ? convertDDMMYYYYToISO(data.dob)
          : null;

      onSave({
        firstName: data.firstName,
        lastName: data.lastName,
        gender: data.gender,
        mobileNumber: data.mobileNumber,
        email: data.email,
        dob: dobValue,
      });
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className={styles.profileForm}
      style={typographyStyle}
    >
      <div className={styles.formHeader}>
        <h1 className={styles.formTitle}>{title}</h1>
      </div>

      <div className={styles.formDivider}></div>

      <div className={styles.formFields}>
        <div className={styles.formRow}>
          <div className={styles.formField}>
            <Controller
              name="firstName"
              control={control}
              rules={{
                required: "First name is required",
                validate: (value) =>
                  validateName(value) || "Please enter a valid first name",
              }}
              render={({ field }) => (
                <div className={styles.inputWrapper}>
                  <FyInput
                    {...field}
                    label="First Name"
                    labelVariant="floating"
                    labelClassName={styles.inputLabel}
                    inputClassName={styles.inputField}
                    inputVariant="outlined"
                    error={!!errors.firstName}
                    errorMessage={errors.firstName?.message}
                  />
                </div>
              )}
            />
          </div>

          <div className={styles.formField}>
            <Controller
              name="lastName"
              control={control}
              rules={{
                required: "Last name is required",
                validate: (value) =>
                  validateName(value) || "Please enter a valid last name",
              }}
              render={({ field }) => (
                <div className={styles.inputWrapper}>
                  <FyInput
                    {...field}
                    label="Last Name"
                    labelVariant="floating"
                    labelClassName={styles.inputLabel}
                    inputClassName={styles.inputField}
                    inputVariant="outlined"
                    error={!!errors.lastName}
                    errorMessage={errors.lastName?.message}
                  />
                </div>
              )}
            />
          </div>
        </div>

        <div className={styles.formRow}>
          <div
            className={`${styles.formField} ${styles.inputWrapper} ${styles.datePickerWrapper}`}
          >
            <Controller
              name="dob"
              control={control}
              rules={{
                validate: validateAge,
              }}
              render={({ field }) => {
                const dobValue = formatDobValue(field.value);
                return (
                  <FyDatePicker
                    key={dobValue || "empty-dob"}
                    preselectedDate={dobValue}
                    ref={field.ref}
                    onChange={(date) => {
                      const formattedDob = formatDobValue(date);
                      field.onChange(formattedDob);
                    }}
                    placeholderText="DD-MM-YYYY"
                    dateFormat="DD-MM-YYYY"
                    error={!!errors.dob}
                    errorMessage={errors.dob?.message}
                    inputLabel="Date of Birth"
                    modalTitle={t("resource.profile.select_dob_date")}
                    className={styles.datePicker}
                    isLabelFloating
                    enableMonthYearSelection
                    minInactiveDate={maxAllowedDate}
                    maxInactiveDate={minAllowedDate}
                    readOnly
                  />
                );
              }}
            />
          </div>

          <div className={styles.formField}>
            <Controller
              name="mobileNumber"
              control={control}
              rules={{
                validate: (value) => {
                  if (!value?.mobile?.trim()) {
                    return "Mobile number is required";
                  }
                  if (value?.isValidNumber === false) {
                    return "Please enter a valid mobile number";
                  }
                  return true;
                },
              }}
              render={({ field }) => (
                <div
                  className={`${styles.inputWrapper} ${styles.mobileNumberWrapper} ${isPhoneVerified ? styles.verifiedField : ""}`}
                >
                  <ProfileMobileNumberInput
                    name={field.name}
                    mobile={field.value?.mobile || ""}
                    countryCode={field.value?.countryCode || countryCode}
                    onChange={field.onChange}
                    label="Mobile Number"
                    isRequired
                    showAsOptional={false}
                    error={errors.mobileNumber}
                    disable={isPhoneVerified}
                    allowDropdown={!hasExistingMobileNumber && !isPhoneVerified}
                    inputClassName={`${styles.inputField} ${isPhoneVerified ? styles.verifiedInput : ""}`}
                    containerClassName={styles.mobileInputContainer}
                    inputContainerClassName={styles.mobilePhoneInput}
                    labelClassName={styles.inputLabel}
                    inputProps={{
                      ref: field.ref,
                      onBlur: field.onBlur,
                      readOnly: hasExistingMobileNumber,
                    }}
                    height="48px"
                  />
                  {isPhoneVerified && (
                    <div className={styles.verifiedIcon}>
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 20 20"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <circle cx="10" cy="10" r="10" fill="#4CAF50" />
                        <path
                          d="M6 10L8.5 12.5L14 7"
                          stroke="white"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </div>
                  )}
                </div>
              )}
            />
          </div>
        </div>

        {userData?.email && (
          <div className={styles.formRow}>
            <div className={styles.formField}>
              <Controller
                name="email"
                control={control}
                rules={{
                  required: "Email is required",
                  pattern: {
                    value: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
                    message: "Invalid email address",
                  },
                }}
                render={({ field }) => (
                  <div
                    className={`${styles.inputWrapper} ${isEmailVerified ? styles.verifiedField : ""}`}
                  >
                    <FyInput
                      {...field}
                      label="Email Address"
                      required={true}
                      labelVariant="floating"
                      labelClassName={styles.inputLabel}
                      inputClassName={`${styles.inputField} ${isEmailVerified ? styles.verifiedInput : ""}`}
                      inputVariant="outlined"
                      error={!!errors.email}
                      errorMessage={errors.email?.message}
                      readOnly={!!userData?.email}
                      disabled={isEmailVerified}
                    />
                    {isEmailVerified && (
                      <div className={styles.verifiedIcon}>
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 20 20"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg"
                        >
                          <circle cx="10" cy="10" r="10" fill="#4CAF50" />
                          <path
                            d="M6 10L8.5 12.5L14 7"
                            stroke="white"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>
                    )}
                  </div>
                )}
              />
            </div>
          </div>
        )}

        <div className={styles.formRow}>
          <div className={styles.formField}>
            <div className={styles.genderSection}>
              <p className={styles.genderLabel}>Gender</p>
              <div className={styles.genderOptions}>
                <Controller
                  name="gender"
                  control={control}
                  render={({ field }) => (
                    <>
                      <label
                        className={styles.radioOption}
                        htmlFor="gender-male"
                      >
                        <input
                          id="gender-male"
                          type="radio"
                          value="male"
                          checked={field.value === "male"}
                          onChange={() => field.onChange("male")}
                          className={styles.radioInput}
                        />
                        <RadioIcon checked={field.value === "male"} />
                        <span className={styles.radioLabel}>Male</span>
                      </label>

                      <label
                        className={styles.radioOption}
                        htmlFor="gender-female"
                      >
                        <input
                          id="gender-female"
                          type="radio"
                          value="female"
                          checked={field.value === "female"}
                          onChange={() => field.onChange("female")}
                          className={styles.radioInput}
                        />
                        <RadioIcon checked={field.value === "female"} />
                        <span className={styles.radioLabel}>Female</span>
                      </label>

                      <label
                        className={styles.radioOption}
                        htmlFor="gender-unisex"
                      >
                        <input
                          id="gender-unisex"
                          type="radio"
                          value="unisex"
                          checked={field.value === "unisex"}
                          onChange={() => field.onChange("unisex")}
                          className={styles.radioInput}
                        />
                        <RadioIcon checked={field.value === "unisex"} />
                        <span className={styles.radioLabel}>Other</span>
                      </label>
                    </>
                  )}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <FyButton
        type="submit"
        className={styles.submitButton}
        disabled={isLoading || !isDirty}
        fullWidth
      >
        {t("resource.facets.update") || "UPDATE"}
      </FyButton>
    </form>
  );
}

export default ProfileDetailsForm;
