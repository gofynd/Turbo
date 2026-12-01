import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  buildCountryData,
  defaultCountries,
  FlagImage,
  parseCountry,
  PhoneInput,
} from "react-international-phone";
import "react-international-phone/style.css";
import { PhoneNumberType, PhoneNumberUtil } from "google-libphonenumber";
import styles from "./profile-mobile-number-input.less";

const phoneUtil = PhoneNumberUtil.getInstance();

// react-international-phone's Argentina masks expose only 10 digit slots, but an Argentine mobile
// in international format is 11 digits (9 + 2-4 digit area code + 6-8 digit subscriber). The mask
// silently drops the 11th digit, so isPhoneValid below can never be satisfied and no Argentine
// customer can save a phone number. Widen the "9" (mobile) variant to 11 slots and leave the
// landline variants untouched.
const AR_MOBILE_MASK = "(.) .... ......";
const phoneCountries = defaultCountries.map((entry) => {
  const country = parseCountry(entry);
  if (country.iso2 !== "ar") return entry;
  return buildCountryData({
    ...country,
    // v4.5 stores `format` as a single string, v4.8+ as a per-prefix map; both accept the map,
    // so normalise to a map to keep the existing landline masks byte-identical.
    format:
      typeof country.format === "string"
        ? { default: country.format, "/^9/": AR_MOBILE_MASK }
        : { ...country.format, "/^9/": AR_MOBILE_MASK },
  });
});
const parsedCountries = phoneCountries.map(parseCountry);

function getCountryByDialCode(dialCode) {
  const normalizedDialCode = dialCode?.toString().replace("+", "");
  return (
    parsedCountries.find(
      (country) => country.dialCode === normalizedDialCode
    ) ||
    parsedCountries.find((country) => country.iso2 === "in") ||
    parsedCountries[0]
  );
}

function isPhoneValid(phoneNumber, countryIso2) {
  try {
    const parsedNumber = phoneUtil.parseAndKeepRawInput(
      phoneNumber,
      countryIso2
    );
    if (!phoneUtil.isValidNumber(parsedNumber)) return false;
    if (countryIso2 === "in") {
      return /^[6-9]\d{9}$/.test(parsedNumber.getNationalNumber().toString());
    }
    const numberType = phoneUtil.getNumberType(parsedNumber);
    return (
      numberType === PhoneNumberType.MOBILE ||
      numberType === PhoneNumberType.FIXED_LINE_OR_MOBILE
    );
  } catch (error) {
    return false;
  }
}

function ProfileMobileNumberInput({
  name,
  mobile = "",
  countryCode = "91",
  onChange,
  label = "Mobile Number",
  error,
  disable = false,
  allowDropdown = true,
  inputClassName = "",
  labelClassName = "",
  inputProps = {},
  height = "48px",
}) {
  const generatedInputId = useId();
  const inputId = inputProps.id || generatedInputId;
  const { ref: externalInputRef, ...phoneInputProps } = inputProps;
  const wrapperRef = useRef(null);
  const phoneInputRef = useRef(null);
  const searchInputRef = useRef(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCountry, setSelectedCountry] = useState(() =>
    getCountryByDialCode(countryCode)
  );

  useEffect(() => {
    const nextCountry = getCountryByDialCode(countryCode);
    setSelectedCountry(nextCountry);
  }, [countryCode]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!wrapperRef.current?.contains(event.target)) {
        setIsDropdownOpen(false);
        setSearchTerm("");
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (isDropdownOpen) {
      searchInputRef.current?.focus();
    }
  }, [isDropdownOpen]);

  const filteredCountries = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    if (!normalizedSearch) return parsedCountries;

    return parsedCountries.filter((country) => {
      const dialCode = `+${country.dialCode}`;
      return (
        country.name.toLowerCase().includes(normalizedSearch) ||
        country.iso2.toLowerCase().includes(normalizedSearch) ||
        dialCode.includes(normalizedSearch)
      );
    });
  }, [searchTerm]);

  const setPhoneInputRef = (node) => {
    phoneInputRef.current = node;

    if (typeof externalInputRef === "function") {
      externalInputRef(node);
    } else if (externalInputRef) {
      externalInputRef.current = node;
    }
  };

  const emitChange = (nextMobile, nextCountry = selectedCountry) => {
    const normalizedMobile = nextMobile?.replace(/\D/g, "") || "";
    onChange?.({
      mobile: normalizedMobile,
      countryCode: nextCountry.dialCode,
      isValidNumber: normalizedMobile
        ? isPhoneValid(
            `+${nextCountry.dialCode}${normalizedMobile}`,
            nextCountry.iso2
          )
        : false,
    });
  };

  const handleCountrySelect = (country) => {
    setIsDropdownOpen(false);
    setSearchTerm("");

    if (country.iso2 === selectedCountry.iso2) {
      return;
    }

    setSelectedCountry(country);
    emitChange("", country);
  };

  const handlePhoneChange = (phone, { country }) => {
    const nextCountry = country || selectedCountry;
    setSelectedCountry(nextCountry);
    emitChange(
      phone.replace(new RegExp(`^\\+${nextCountry.dialCode}`), ""),
      nextCountry
    );
  };

  const toggleDropdown = () => {
    if (disable || !allowDropdown) return;
    setIsDropdownOpen((current) => !current);
  };

  return (
    <div
      ref={wrapperRef}
      className={`${styles.mobileInputWrapper} ${error ? styles.errorInput : ""}`}
    >
      <label
        className={`${styles.inputTitle} ${labelClassName}`}
        htmlFor={inputId}
      >
        {label}
        <span className={styles.required}> * </span>
      </label>

      <div
        className={styles.phoneInputShell}
        style={{ height }}
        aria-disabled={disable}
      >
        <button
          type="button"
          className={styles.countryButton}
          onClick={toggleDropdown}
          disabled={disable || !allowDropdown}
          aria-label="Select country code"
          aria-expanded={isDropdownOpen}
        >
          <FlagImage iso2={selectedCountry.iso2} size={20} />
          {allowDropdown && <span className={styles.dropdownArrow} />}
        </button>

        <span className={styles.dialCode}>+{selectedCountry.dialCode}</span>

        <PhoneInput
          key={selectedCountry.iso2}
          ref={setPhoneInputRef}
          name={name}
          countries={phoneCountries}
          defaultCountry={selectedCountry.iso2}
          value={mobile ? `+${selectedCountry.dialCode}${mobile}` : ""}
          onChange={handlePhoneChange}
          forceDialCode
          disableCountryGuess
          disableDialCodePrefill
          disableDialCodeAndPrefix
          hideDropdown
          disabled={disable}
          className={styles.phoneInputContainer}
          inputClassName={`${styles.mobileNumberInput} ${inputClassName}`}
          countrySelectorStyleProps={{
            className: styles.hiddenCountrySelector,
            buttonClassName: styles.hiddenCountryButton,
          }}
          inputProps={{
            ...phoneInputProps,
            id: inputId,
            autoComplete: "tel",
          }}
          style={{
            "--react-international-phone-height": height,
            "--react-international-phone-width": "100%",
            "--react-international-phone-border-radius": "0",
            "--react-international-phone-border-color": "transparent",
            "--react-international-phone-background-color": "transparent",
            "--react-international-phone-text-color":
              "var(--textHeading, #26201a)",
            "--react-international-phone-font-size": "12px",
          }}
        />
      </div>

      {isDropdownOpen && (
        <div className={styles.countryDropdown}>
          <input
            ref={searchInputRef}
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            className={styles.countrySearch}
            placeholder="Search country"
            aria-label="Search country"
          />
          <ul className={styles.countryList} role="listbox">
            {filteredCountries.map((country) => (
              <li
                key={country.iso2}
                role="option"
                aria-selected={country.iso2 === selectedCountry.iso2}
              >
                <button
                  type="button"
                  className={styles.countryOption}
                  onClick={() => handleCountrySelect(country)}
                >
                  <FlagImage iso2={country.iso2} size={20} />
                  <span className={styles.countryName}>{country.name}</span>
                  <span className={styles.countryDialCode}>
                    +{country.dialCode}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {filteredCountries.length === 0 && (
            <p className={styles.emptySearch}>No country found</p>
          )}
        </div>
      )}

      {error && <span className={styles.errorText}>{error.message}</span>}
    </div>
  );
}

export default ProfileMobileNumberInput;
