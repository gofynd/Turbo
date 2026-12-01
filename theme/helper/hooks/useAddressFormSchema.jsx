import { useState, useEffect, useMemo, useRef } from "react";
import { useGlobalStore, useGlobalTranslation } from "fdk-core/utils";
import { FETCH_LOCALITIES } from "../../queries/internationlQuery";
import { LOCALITY } from "../../queries/logisticsQuery";
import {
  capitalize,
  translateDynamicLabel,
  createFieldValidation,
} from "../utils";
import { useSnackbar } from "./hooks";
import { useThemeFeature } from "./useThemeFeature";
import { useGoogleMapConfig } from "./useGoogleMapConfig";
import {
  getAddressFieldKey,
  getAddressLocalityParents,
  getAddressLocalityFilters,
} from "../address-localities";
import { isDeliveryLocationInCountry } from "../address-country";

export const useAddressFormSchema = ({
  fpi,
  countryCode,
  countryIso,
  addressTemplate,
  addressFields,
  addressItem,
}) => {
  const { t } = useGlobalTranslation("translation");
  const { selectedAddress } = useGlobalStore(fpi?.getters?.CUSTOM_VALUE);
  const locationDetails = useGlobalStore(fpi?.getters?.LOCATION_DETAILS);
  const isLoggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const platformData = useGlobalStore(fpi.getters.PLATFORM_DATA);
  const [formFields, SetFormFields] = useState(null);
  const [dropdownData, setDropdownData] = useState(null);
  const [disableField, setDisableField] = useState(null);
  const localityRequests = useRef({ generation: 0, fields: new Map() });
  const pinRequest = useRef(0);

  const { showSnackbar } = useSnackbar();
  const { isServiceability } = useThemeFeature({ fpi });
  const { isCheckoutMap } = useGoogleMapConfig({ fpi });
  const isEmailRequired =
    !!platformData?.required_fields?.email?.is_required &&
    platformData?.required_fields?.email?.level === "hard";

  const resetNextFieldRecursively = (slug, setValue, visited = new Set()) => {
    const field = addressFieldsMap?.[slug];
    if (!field || visited.has(slug)) return;
    visited.add(slug);
    if (field.next) {
      resetNextFieldRecursively(field.next, setValue, visited);
    }
    const key = getAddressFieldKey(slug);
    localityRequests.current.fields.delete(key);
    if (field.input === "list") {
      setDropdownData((prev) => ({ ...prev, [key]: [] }));
    }
    setDisableField((prev) => ({ ...prev, [key]: true }));
    setValue(key, "");
  };

  const handleFieldChange = ({ next }) => {
    const { generation } = localityRequests.current;
    return (_, { setValue, getValues }) => {
      if (!next || generation !== localityRequests.current.generation) return;
      const key = getAddressFieldKey(next);
      resetNextFieldRecursively(next, setValue);
      if (addressFieldsMap[next]?.input === "list") {
        getLocalityValues(next, key, getValues());
      } else {
        setDisableField((prev) => ({
          ...prev,
          [key]:
            getAddressLocalityFilters(next, addressFieldsMap, getValues()) ===
            null,
        }));
      }
    };
  };

  const getLocality = (posttype, postcode) => {
    return fpi
      .executeGQL(
        LOCALITY,
        {
          locality: posttype,
          localityValue: `${postcode}`,
          country: countryIso,
        },
        { skipStoreUpdate: true }
      )
      .then((res) => {
        const data = { showError: false, errorMsg: "" };
        const localityObj = res?.data?.locality || false;
        if (localityObj) {
          if (posttype === "pincode") {
            localityObj?.localities.forEach((locality) => {
              switch (locality.type) {
                case "city":
                  data.city = capitalize(locality.display_name);
                  break;
                case "state":
                  data.state = capitalize(locality.display_name);
                  break;
                case "country":
                  data.country = capitalize(locality.display_name);
                  break;
                default:
                  break;
              }
            });
          }

          return data;
        } else {
          showSnackbar(
            res?.errors?.[0]?.message || "Pincode verification failed",
            "error"
          );
          data.showError = true;
          data.errorMsg =
            res?.errors?.[0]?.message || "Pincode verification failed";
          return data;
        }
      });
  };

  const handlePinChange = async (value, methods) => {
    const { setValue, setError, trigger, getValues } = methods;
    const request = ++pinRequest.current;
    const { generation } = localityRequests.current;
    const isCurrent = () =>
      request === pinRequest.current &&
      generation === localityRequests.current.generation;
    const isPinValid = await trigger("area_code");
    if (!isPinValid || !isCurrent()) return;

    try {
      const data = await getLocality("pincode", value);
      if (!isCurrent()) return;
      if (data?.showError) {
        setValue("city", "", { shouldValidate: false });
        setValue("state", "", { shouldValidate: false });
        setError("area_code", { type: "manual", message: data.errorMsg });
      } else {
        setValue("city", data.city || "", { shouldValidate: true });
        setValue("state", data.state || "", { shouldValidate: true });
      }
      if (getValues) {
        Object.values(addressFieldsMap).forEach((field) => {
          if (field.input === "list") {
            getLocalityValues(
              field.slug,
              getAddressFieldKey(field.slug),
              getValues()
            );
          }
        });
      }
    } catch (error) {
      if (isCurrent()) {
        setError("area_code", {
          type: "manual",
          message: t("resource.common.address.pincode_verification_failure"),
        });
      }
    }
  };

  function convertField(field) {
    const {
      input,
      slug,
      display_name: display,
      required,
      next,
      prev,
      edit,
      values,
    } = field;

    const isMapLocationField =
      isServiceability &&
      isCheckoutMap &&
      countryIso === "IN" &&
      ["pincode", "state", "city"].includes(slug);

    let type = input;
    if (input === "textbox") {
      type = slug === "phone" ? "mobile" : "text";
    }
    const key = getAddressFieldKey(slug);
    const emailFieldSchema =
      slug === "email" ? { ...field, required: isEmailRequired } : null;

    const formField = {
      key,
      display,
      type,
      required: emailFieldSchema ? isEmailRequired : required,
      fullWidth: false,
      validation: {
        validate: createFieldValidation(emailFieldSchema || field, t),
      },
      disabled:
        !!prev &&
        getAddressLocalityFilters(slug, addressFieldsMap, initialValues) ===
          null,
      readOnly: !edit,
      // Keep map fields registered and validated. Only reveal them when they
      // need correction; valid map selections retain the existing compact UI.
      ...(isMapLocationField && {
        hideWhenValid: true,
        disabled: false,
        readOnly: false,
      }),
    };
    if (slug === "pincode" && values?.get_one?.operation_id === "getLocality") {
      formField.onChange = handlePinChange;
    }
    if (slug === "phone") {
      formField.countryCode = countryCode?.replace("+", "");
      formField.countryIso = countryIso?.toLowerCase();
    }
    if (type === "list") {
      formField.disabled =
        getAddressLocalityFilters(slug, addressFieldsMap, initialValues) ===
        null;
      getLocalityValues(slug, key, initialValues);
      const { generation } = localityRequests.current;
      formField.optionDependencies = getAddressLocalityParents(
        slug,
        addressFieldsMap
      ).map(getAddressFieldKey);
      // Loading prefilled options must never run onChange, which intentionally
      // clears descendants after the customer changes a parent field.
      formField.onLoadOptions = ({ getValues }) => {
        if (generation === localityRequests.current.generation && getValues) {
          return getLocalityValues(slug, key, getValues());
        }
      };
      formField.onChange = handleFieldChange({ next, slug });
    } else if (next && !formField.onChange) {
      formField.onChange = handleFieldChange({ next, slug });
    }
    return formField;
  }

  const convertDropdownOptions = (items) => {
    return items.map(({ display_name }) => ({
      key: display_name,
      display: display_name,
    }));
  };

  const getLocalityValues = (slug, key, values = {}) => {
    const requests = localityRequests.current;
    const filters = getAddressLocalityFilters(slug, addressFieldsMap, values);
    if (!countryIso || filters === null) {
      requests.fields.delete(key);
      setDropdownData((prev) => ({ ...prev, [key]: [] }));
      setDisableField((prev) => ({ ...prev, [key]: true }));
      return;
    }
    const payload = {
      pageNo: 1,
      pageSize: 1000,
      country: countryIso,
      locality: slug,
      ...filters,
    };
    const requestKey = JSON.stringify(payload);
    const previous = requests.fields.get(key);
    if (previous?.key === requestKey) return previous.promise;

    const request = { key: requestKey, generation: requests.generation };
    requests.fields.set(key, request);
    const isCurrent = () =>
      request.generation === requests.generation &&
      requests.fields.get(key) === request;
    setDropdownData((prev) => ({ ...prev, [key]: [] }));
    setDisableField((prev) => ({ ...prev, [key]: false }));
    request.promise = Promise.resolve()
      .then(() => fpi.executeGQL(FETCH_LOCALITIES, payload))
      .then((res) => {
        if (!isCurrent()) return;
        const items = res?.data?.localities?.items;
        if (res?.errors?.length || !Array.isArray(items)) {
          throw new Error("Unable to load address options.");
        }
        const dropdownOptions = convertDropdownOptions(items);
        setDropdownData((prev) => ({ ...prev, [key]: dropdownOptions }));
      })
      .catch(() => {
        // Allow retrying the same selection after an API failure. An obsolete
        // country or parent response must not replace the current options.
        if (isCurrent()) requests.fields.delete(key);
      });
    return request.promise;
  };

  const renderTemplate = (template) => {
    let currentIndex = 0;
    const output = [
      {
        group: `addressInfo${currentIndex}`,
        groupLabel: `addressInfo${currentIndex}`,
        fields: [],
      },
    ];
    for (let i = 0; i < template?.length; i++) {
      const char = template[i];
      if (char === "{") {
        let braceCounter = 1;
        let closingIndex;
        for (let j = i + 1; j < template.length; j++) {
          if (template[j] === "{") braceCounter++;
          else if (template[j] === "}") braceCounter--;
          if (braceCounter === 0) {
            closingIndex = j;
            break;
          }
        }
        const key = template.slice(i + 1, closingIndex);
        const obj = addressFieldsMap[key];
        const convertedField = convertField(obj);
        if (convertedField) {
          output[currentIndex]?.fields.push(convertedField);
        }
        i = closingIndex;
      } else if (char === "_") {
        currentIndex++;
        output[currentIndex] = {
          group: `addressInfo${currentIndex}`,
          groupLabel: `addressInfo${currentIndex}`,
          fields: [],
        };
      }
    }
    return output;
  };

  const addressFieldsMap = useMemo(() => {
    if (!addressFields) return {};
    const prevFieldMap = addressFields.reduce((acc, field) => {
      if (field.next) {
        acc[field.next] = field.slug;
      }
      return acc;
    }, {});
    return addressFields.reduce((acc, field) => {
      acc[field.slug] = prevFieldMap[field.slug]
        ? { ...field, prev: prevFieldMap[field.slug] }
        : field;
      return acc;
    }, {});
  }, [addressFields]);

  const defaultAddressItem = useMemo(() => {
    const addressfields = Object.keys(addressFieldsMap);
    return addressfields.reduce((acc, field) => {
      const key = getAddressFieldKey(field);
      const value = locationDetails?.[key] ?? locationDetails?.[field];
      if (locationDetails?.country_iso_code === countryIso && value) {
        acc[key] = value;
      }
      return acc;
    }, {});
  }, [locationDetails, addressFieldsMap, countryIso]);

  // A delivery draft only seeds a form for its own country. A pincode-only
  // location has no country_iso_code; LOCATION_DETAILS from its lookup does.
  const isSelectedAddressInCountry =
    (!selectedAddress?.country_iso_code ||
      selectedAddress.country_iso_code === countryIso) &&
    isDeliveryLocationInCountry(
      selectedAddress,
      { iso2: countryIso },
      locationDetails
    );

  // Edit values are authoritative: never fill a missing edit field from the
  // header's unrelated delivery address. New forms can use the delivery draft.
  const initialValues = addressItem || {
    ...defaultAddressItem,
    ...(!selectedAddress?.id && isSelectedAddressInCountry && selectedAddress),
  };
  const initialValuesKey = JSON.stringify(initialValues);

  useEffect(() => {
    const requests = localityRequests.current;
    requests.generation += 1;
    requests.fields.clear();

    // Reset dropdown data and disable field state when country/template changes
    // This ensures we don't use stale data from previous country
    setDropdownData(null);
    setDisableField(null);

    const schema =
      addressTemplate && addressFields ? renderTemplate(addressTemplate) : null;
    SetFormFields(schema);

    return () => {
      requests.generation += 1;
      requests.fields.clear();
    };
  }, [
    addressTemplate,
    addressFields,
    countryIso,
    countryCode,
    isEmailRequired,
    initialValuesKey,
  ]);

  const formSchema = useMemo(() => {
    // If formFields is null/undefined, return empty array for backward compatibility
    // This ensures formSchema is always an array and doesn't break components expecting an array
    if (!formFields) return [];

    // If dropdownData is not yet loaded, return formFields without dropdown options
    // This allows the form to render immediately with basic fields
    if (!dropdownData) return formFields;

    return formFields?.map((group) => ({
      ...group,
      fields: group.fields.map((field) => {
        const updatedField = {
          ...field,
          disabled: disableField?.[field.key] ?? field.disabled,
        };
        if (dropdownData[field.key]) {
          updatedField.enum = dropdownData[field.key];
        }
        return updatedField;
      }),
    }));
  }, [formFields, dropdownData, disableField, countryIso]); // Add countryIso to ensure schema updates when country changes

  // A new object on every parent render resets the form after a failed save,
  // discarding the customer's map selection and their corrections.
  const initialAddressItem = useMemo(() => {
    if (selectedAddress?.id) return null;
    const draft = {
      ...defaultAddressItem,
      ...(isSelectedAddressInCountry && selectedAddress),
    };
    if (!Object.keys(draft).length) return null;
    return {
      ...draft,
      ...(isLoggedIn && { is_default_address: true }),
    };
  }, [
    selectedAddress,
    defaultAddressItem,
    countryIso,
    isLoggedIn,
    isSelectedAddressInCountry,
  ]);

  return {
    formSchema,
    defaultAddressItem: initialAddressItem,
  };
};
