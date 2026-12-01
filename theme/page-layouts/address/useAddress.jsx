import { useEffect, useRef, useState } from "react";
import { useGlobalStore } from "fdk-core/utils";
import {
  ADDRESS_LIST,
  ADD_ADDRESS,
  UPDATE_ADDRESS,
  REMOVE_ADDRESS,
} from "../../queries/addressQuery";
import useInternational from "../../components/header/useInternational";
import { useAddressFormSchema, useGoogleMapConfig } from "../../helper/hooks";
import { getAddressInput } from "../../helper/address-input";
import { getAddressCountryOptions, findAddressCountry } from "../../helper/address-country";

const useAddress = (fpi, pageName) => {
  const {
    countryCurrencies,
    fetchCountrieDetails,
    countryDetails,
    currentCountry,
    isInternational,
  } = useInternational({
    fpi,
  });
  const [selectedCountry, setSelectedCountry] = useState(currentCountry);
  const [countrySearchText, setCountrySearchText] = useState("");
  const { isGoogleMap, mapApiKey } = useGoogleMapConfig({ fpi });

  const countryChangeRequest = useRef(0);
  // The header country this effect has already acted on. Tracking it means a
  // user-driven selection (handled in setI18nDetails) is never reverted just
  // because it differs from the header.
  const syncedHeaderCountry = useRef(null);
  const [countryLoadError, setCountryLoadError] = useState(false);

  // The header can change the global delivery country. Adopt it only once its
  // schema has loaded: showing a country while countryDetails still describes
  // the previous one would validate the form against the wrong address fields
  // and phone rules. On failure the previous selection is kept and the failure
  // is surfaced through countryLoadError.
  useEffect(() => {
    const iso2 = currentCountry?.iso2;
    if (!iso2 || syncedHeaderCountry.current === iso2) return undefined;
    syncedHeaderCountry.current = iso2;

    if (iso2 === countryDetails?.iso2) {
      setCountryLoadError(false);
      setSelectedCountry(currentCountry);
      return undefined;
    }

    let active = true;
    countryChangeRequest.current += 1;
    const request = countryChangeRequest.current;
    const fail = () => {
      if (!active || request !== countryChangeRequest.current) return;
      // Allow a later render to retry this country.
      syncedHeaderCountry.current = null;
      setCountryLoadError(true);
    };

    fetchCountrieDetails(
      { countryIsoCode: iso2 },
      { skipStoreUpdate: true }
    )
      .then((response) => {
        if (!active || request !== countryChangeRequest.current) return;
        if (
          response?.errors?.length ||
          response?.data?.country?.iso2 !== iso2
        ) {
          fail();
          return;
        }
        setCountryLoadError(false);
        setSelectedCountry(currentCountry);
        fpi.custom.setValue("countryDetails", response.data.country);
      })
      .catch(fail);

    return () => {
      active = false;
    };
  }, [currentCountry?.iso2, countryDetails?.iso2]);

  const { formSchema } = useAddressFormSchema({
    fpi,
    countryCode: selectedCountry?.phone_code,
    countryIso: selectedCountry?.iso2,
    addressTemplate: countryDetails?.fields?.address_template?.checkout_form,
    addressFields: countryDetails?.fields?.address,
  });



  // Commit the selected country only once its schema has loaded, so the form
  // can never show one country while validating against another's address
  // fields and phone rules. Mirrors the checkout and profile address flows.
  // Resolves true when the country was applied, false when it was not.
  const setI18nDetails = async (e) => {
    const country = findAddressCountry(countryCurrencies, e);
    if (!country?.iso2) return false;
    if (country.iso2 === countryDetails?.iso2) {
      setSelectedCountry(country);
      return true;
    }

    countryChangeRequest.current += 1;
    const request = countryChangeRequest.current;
    let response;
    try {
      response = await fetchCountrieDetails(
        { countryIsoCode: country.iso2 },
        { skipStoreUpdate: true }
      );
    } catch {
      return false;
    }
    // A newer country change superseded this one.
    if (request !== countryChangeRequest.current) return false;
    if (
      response?.errors?.length ||
      response?.data?.country?.iso2 !== country.iso2
    )
      return false;

    setSelectedCountry(country);
    fpi.custom.setValue("countryDetails", response.data.country);
    return true;
  };

  const handleCountrySearch = (event) => {
    setCountrySearchText(event);
  };

  const getFilteredCountries = () =>
    getAddressCountryOptions(countryCurrencies, countrySearchText);

  const getFormattedAddress = (addr) => {
    return `${addr.address}, ${addr.area}${addr.landmark.length > 0 ? `, ${addr.landmark}` : ""}${addr.sector ? `, ${addr.sector}` : ""}${addr.city ? `, ${addr.city}` : ""}${addr.area_code ? `, - ${addr.area_code}` : ""}`;
  };

  const fetchAddresses = () => {
    return fpi.executeGQL(ADDRESS_LIST);
  };

  const addAddress = (obj) => {
    // Convert country object to country name string if it's an object
    // Handles: countryCurrencies objects (with name/display_name/iso2) and API country objects
    if (obj.country && typeof obj.country === "object" && obj.country !== null) {
      obj.country = obj.country.display_name || obj.country.name || obj.country.iso2 || String(obj.country);
    }
    const payload = {
      address2Input: getAddressInput(obj, { isNew: true }),
    };
    return fpi.executeGQL(ADD_ADDRESS, payload);
  };

  const updateAddress = (data, addressId) => {
    const add = data;
    // Convert country object to country name string if it's an object
    if (add.country && typeof add.country === "object" && add.country !== null) {
      add.country = add.country.display_name || add.country.name || add.country.iso2 || String(add.country);
    }
    delete add?.custom_json;
    delete add?.otherAddressType;
    /* eslint-disable no-underscore-dangle */
    delete add?.__typename;
    const payload = {
      id: addressId,
      address2Input: getAddressInput(add),
    };

    return fpi.executeGQL(UPDATE_ADDRESS, payload);
  };

  const removeAddress = (addressId) => {
    return fpi.executeGQL(REMOVE_ADDRESS, { id: addressId });
  };

  return {
    mapApiKey: isGoogleMap ? mapApiKey : "",
    fetchAddresses,
    addAddress,
    updateAddress,
    removeAddress,
    getFormattedAddress,
    isInternationalShippingEnabled: isInternational,
    defaultFormSchema: formSchema,
    setI18nDetails,
    handleCountrySearch,
    getFilteredCountries,
    selectedCountry,
    countryDetails,
    countryLoadError,
  };
};

export default useAddress;
