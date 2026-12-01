import React, {
  useState,
  useMemo,
  useRef,
  useCallback,
  useEffect,
} from "react";
import { createPortal } from "react-dom";
import { useLocation, useParams } from "react-router-dom";
import qs from "qs";
import styles from "./location-modal.less";
import { GoogleMap, useJsApiLoader } from "@react-google-maps/api";
import { useGlobalStore, useGlobalTranslation } from "fdk-core/utils";
import { getAddressFromComponents } from "../../../helper/utils";
import { LOCALITY, VALIDATE_ADDRESS } from "../../../queries/logisticsQuery";
import { refreshCurrentPageTheme } from "../../../helper/lib";
import {
  useGoogleMapConfig,
  useStateRef,
  useAddress,
  useSnackbar,
  useThemeConfig,
} from "../../../helper/hooks";
import Modal from "@gofynd/theme-template/components/core/modal/modal";
import "@gofynd/theme-template/components/core/modal/modal.css";
import FyButton from "@gofynd/theme-template/components/core/fy-button/fy-button";
import "@gofynd/theme-template/components/core/fy-button/fy-button.css";
import Autocomplete from "react-google-autocomplete";
import PlacesInput from "./component/places-input/places-input";
import ServiceabilityInputs from "./component/serviceability-inputs/serviceability-inputs";
import AddressList from "./component/address-list/address-list";
import ListRenderer from "./component/list-renderer/list-renderer";
import EmptyLocation from "./component/empty-location/empty-location";
import BackIcon from "../../../assets/images/back.svg";
import CloseIcon from "../../../assets/images/close.svg";
import SearchIcon from "../../../assets/images/search.svg";
import LocateIcon from "../../../assets/images/locate.svg";
import LocationPinIcon from "../../../assets/images/location-pin.svg";
import MarkerIcon from "../../../assets/images/marker.svg";
import LocationIcon from "../../../assets/images/location.svg";
import Shimmer from "../../shimmer/shimmer";
import {
  getHeaderMapPoint,
  getHeaderLocationEntry,
  geocodeHeaderPostcode,
  GOOGLE_GEOCODE_LANGUAGE,
} from "./header-location-map";
import { getMissingServiceabilityFields } from "./delivery-location";
import {
  getGoogleLocalityCandidates,
  mergeLocalityCandidates,
  needsServiceabilityResolution,
  resolveMapServiceabilityFields,
} from "./header-location-resolve";

function LocationModal({
  fpi,
  isOpen = false,
  onClose = () => {},
  onConfirm = () => {},
}) {
  const { t } = useGlobalTranslation("translation");
  const location = useLocation();
  const params = useParams();
  const { globalConfig } = useThemeConfig({ fpi });
  const showMobileIcons = !!globalConfig?.show_mobile_icons;
  const { isHeaderMap, mapApiKey } = useGoogleMapConfig({ fpi });
  const { isLoaded: isMapLoaded } = useJsApiLoader({
    googleMapsApiKey: mapApiKey,
    id: "google-maps-script",
    libraries: ["places"],
  });
  const addressState = useGlobalStore(fpi.getters.ADDRESS) || {};
  const { address = [] } = addressState;
  const loggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const i18nDetails = useGlobalStore(fpi.getters.i18N_DETAILS);
  const {
    selectedAddress,
    countryDetails,
    autoLocationError,
    serviceabilityModalSource,
  } = useGlobalStore(fpi?.getters?.CUSTOM_VALUE);
  const entryMode = getHeaderLocationEntry({
    isHeaderMap,
    source: serviceabilityModalSource,
    selectedAddress,
    addresses: addressState.address,
    addressesLoading: addressState.loading,
    loggedIn,
  });
  const [isMapDisplayed, setIsMapDisplayed] = useState(
    () => entryMode === "map" || entryMode === "postcode"
  );
  const [currentAddress, setCurrentAddress, currentAddressRef] =
    useStateRef(selectedAddress);
  const [placesInputText, setPlacesInputText] = useState("");
  const [placePredictions, setPlacePredictions] = useState({
    results: [],
    isLoading: false,
  });
  const [isValidationError, setIsValidationError] = useState(false);
  const [isLocationError, setIsLocationError] = useState(false);
  const [isAddressResolving, setIsAddressResolving] = useState(false);
  const [isAddressListEmpty, setIsAddressListEmpty] = useState(false);
  const mapRef = useRef(null);
  const placesServiceRef = useRef(null);
  const geocodeRequestRef = useRef(0);
  const placeRequestRef = useRef(0);
  const [isConfirming, setIsConfirming] = useState(false);
  // Confirming applies selectedAddress before the modal closes; that update
  // must not be mistaken for an outside change that leaves the map.
  const confirmingRef = useRef(false);
  const mapCoordinatesRef = useRef(getHeaderMapPoint(selectedAddress));
  const entryStartedRef = useRef(false);
  const directMapEntryRef = useRef(isMapDisplayed);
  const entryRequestRef = useRef(0);
  const entryAbortRef = useRef(null);

  const { fetchAddresses, updateAddress } = useAddress({ fpi });
  const { showSnackbar } = useSnackbar();

  const cancelMapEntry = useCallback(() => {
    entryStartedRef.current = true;
    directMapEntryRef.current = false;
    entryRequestRef.current += 1;
    entryAbortRef.current?.abort();
    entryAbortRef.current = null;
    setIsAddressResolving(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    if (entryStartedRef.current) {
      if (confirmingRef.current) return undefined;
      cancelMapEntry();
      setIsMapDisplayed(false);
      return undefined;
    }
    if (entryMode === "wait") return undefined;
    entryStartedRef.current = true;
    if (entryMode === "list") return undefined;
    let active = true;
    const request = ++entryRequestRef.current;
    const controller = new AbortController();
    entryAbortRef.current = controller;
    const current = () => active && request === entryRequestRef.current;
    const openMap = (point, draft = null) => {
      if (!current()) return;
      directMapEntryRef.current = true;
      mapCoordinatesRef.current = point;
      setCurrentAddress(
        draft
          ? {
              ...draft,
              area_code: draft.area_code || draft.pincode,
              geo_location: { latitude: point.lat, longitude: point.lng },
            }
          : null
      );
      setIsAddressResolving(false);
      setIsMapDisplayed(true);
    };
    const failed = () => {
      if (!current()) return;
      directMapEntryRef.current = false;
      setIsAddressResolving(false);
      setIsMapDisplayed(false);
      setIsLocationError(true);
    };
    if (entryMode === "map") {
      openMap(getHeaderMapPoint(selectedAddress), selectedAddress);
    } else if (entryMode === "postcode") {
      setIsAddressResolving(true);
      geocodeHeaderPostcode(
        selectedAddress,
        mapApiKey,
        countryDetails?.iso2 || i18nDetails?.countryCode,
        controller.signal
      )
        .then(({ point, components }) => {
          openMap(point, {
            ...getAddressFromComponents(components),
            map_locality_candidates: getGoogleLocalityCandidates(components),
            ...selectedAddress,
          });
        })
        .catch(failed);
    } else if (navigator?.permissions?.query && navigator?.geolocation) {
      // Checking permission does not request it. Keep search available unless
      // the visitor has already allowed the browser to supply a GPS position.
      navigator.permissions
        .query({ name: "geolocation" })
        .then((permission) => {
          if (!current() || permission.state !== "granted") return;
          directMapEntryRef.current = true;
          setIsAddressResolving(true);
          setIsMapDisplayed(true);
          navigator.geolocation.getCurrentPosition(
            (position) => {
              const point = getHeaderMapPoint({
                geo_location: {
                  latitude: position?.coords?.latitude,
                  longitude: position?.coords?.longitude,
                },
              });
              if (point) openMap(point);
              else failed();
            },
            failed,
            { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
          );
        })
        .catch(failed);
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    isOpen,
    entryMode,
    selectedAddress,
    mapApiKey,
    countryDetails?.iso2,
    i18nDetails?.countryCode,
    cancelMapEntry,
  ]);

  const autoLocationMessage =
    {
      permission_denied: "resource.header.auto_location_permission_denied",
    }[autoLocationError] || "resource.header.auto_location_unavailable";

  const isMapCountryError = useMemo(() => {
    return (
      !!currentAddress?.country_iso_code &&
      i18nDetails?.countryCode !== currentAddress?.country_iso_code
    );
  }, [i18nDetails, currentAddress]);

  // UAE-style countries serve by city and Google returns no postal code there,
  // so CONFIRM must follow the country's serviceability fields, not area_code.
  // Google's names are converted to Fynd's list names (e.g. Kuwait: Salmiya ->
  // Hawalli governorate) before CONFIRM is offered. Pincode-only countries skip it.
  const [resolvedMapAddress, setResolvedMapAddress] = useState(null);
  const needsFieldResolution = needsServiceabilityResolution(
    currentAddress,
    countryDetails
  );
  useEffect(() => {
    if (!needsFieldResolution) return undefined;
    let active = true;
    resolveMapServiceabilityFields(fpi, currentAddress, countryDetails)
      .catch(() => currentAddress)
      .then((address) => {
        if (active) setResolvedMapAddress({ source: currentAddress, address });
      });
    return () => {
      active = false;
    };
  }, [currentAddress, countryDetails, needsFieldResolution]);
  const isResolvingServiceability =
    needsFieldResolution && resolvedMapAddress?.source !== currentAddress;
  const missingServiceabilityFields = useMemo(() => {
    if (isResolvingServiceability) return [];
    return getMissingServiceabilityFields(
      needsFieldResolution ? resolvedMapAddress?.address : currentAddress,
      countryDetails
    );
  }, [
    currentAddress,
    countryDetails,
    needsFieldResolution,
    isResolvingServiceability,
    resolvedMapAddress,
  ]);

  const handleCurrentLocClick = () => {
    cancelMapEntry();
    if (!navigator?.geolocation || !mapApiKey) return;

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        if (isHeaderMap) {
          setCurrentAddress(null);
          mapCoordinatesRef.current = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          };
          setIsMapDisplayed(true);
          setPlacesInputText("");
        } else {
          try {
            const response = await fetch(
              `https://maps.googleapis.com/maps/api/geocode/json?latlng=${position.coords.latitude},${position.coords.longitude}&language=${GOOGLE_GEOCODE_LANGUAGE}&key=${mapApiKey}`
            );
            const data = await response.json();
            if (data.results.length > 0) {
              const address = getAddressFromComponents(
                data.results[0].address_components
              );
              if (address) {
                const currentLocation = {
                  ...address,
                  map_locality_candidates: getGoogleLocalityCandidates(
                    data.results[0].address_components
                  ),
                  geo_location: {
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude,
                  },
                };
                setCurrentAddress(currentLocation);
                handleAddressConfirmation(currentLocation);
              }
            } else {
              throw new Error("No results found");
            }
          } catch (error) {
            setIsLocationError(true);
          }
        }
      },
      (err) => {
        setIsLocationError(true);
      }
    );
  };

  const fetchLocality = (pincode) => {
    const payload = {
      locality: "pincode",
      localityValue: pincode,
      country: countryDetails?.iso2,
    };

    return fpi.executeGQL(LOCALITY, payload).then((response) => {
      if (response?.errors) {
        throw response?.errors?.[0];
      }
      return response;
    });
  };

  const handlePincodeSubmit = async ({ pincode }, { setError }) => {
    try {
      await fetchLocality(pincode);
      const filterQuery = qs.parse(location?.search || "", {
        ignoreQueryPrefix: true,
      });
      refreshCurrentPageTheme({
        fpi,
        router: {
          params,
          filterQuery,
          pathname: location?.pathname,
          path: location?.pathname,
          search: location?.search,
        },
      });
      onConfirm({ area_code: pincode });
      // fetchDeliveryPromise()
      //   .then(() => {
      //     onConfirm({ area_code: pincode })
      //     // handleLocationModalClose();
      //   })
      //   .catch((error) => {
      //     // setServicibilityError({
      //     //   message: error?.message || "Something went wrong",
      //     // });
      //   });
    } catch (error) {
      setError("root", error?.message || "Something went wrong");
    }
  };

  const handlePlaceOnChange = useCallback(
    (e) => {
      cancelMapEntry();
      setPlacesInputText(e.target.value);
      setIsLocationError(false);
    },
    [cancelMapEntry]
  );

  const handlePlacesServiceReady = useCallback((service) => {
    placesServiceRef.current = service;
  }, []);

  const handlePlacePredictionsUpdate = useCallback(
    ({ placePredictions, isPlacePredictionsLoading }) => {
      setPlacePredictions({
        results: placePredictions,
        isLoading: isPlacePredictionsLoading,
      });
    },
    []
  );

  const resolveAddressAtCoordinates = useCallback(
    ({ lat, lng, fallbackAddress = {} }) => {
      const requestId = ++geocodeRequestRef.current;
      setIsAddressResolving(true);
      setCurrentAddress(null);

      const geocoder = new window.google.maps.Geocoder();
      geocoder.geocode(
        { location: { lat, lng }, language: GOOGLE_GEOCODE_LANGUAGE },
        (results, status) => {
          if (requestId !== geocodeRequestRef.current) return;

          if (status === "OK" && results[0]) {
            const reverseGeocodedAddress = getAddressFromComponents(
              results[0].address_components
            );
            setCurrentAddress({
              address:
                fallbackAddress.address || reverseGeocodedAddress.address,
              area: fallbackAddress.area || reverseGeocodedAddress.area,
              landmark:
                fallbackAddress.landmark || reverseGeocodedAddress.landmark,
              city: fallbackAddress.city || reverseGeocodedAddress.city,
              state: fallbackAddress.state || reverseGeocodedAddress.state,
              area_code:
                fallbackAddress.area_code || reverseGeocodedAddress.area_code,
              country:
                fallbackAddress.country || reverseGeocodedAddress.country,
              country_iso_code:
                fallbackAddress.country_iso_code ||
                reverseGeocodedAddress.country_iso_code,
              map_locality_candidates: mergeLocalityCandidates(
                fallbackAddress.map_locality_candidates,
                getGoogleLocalityCandidates(results[0].address_components)
              ),
              geo_location: {
                latitude: lat,
                longitude: lng,
              },
            });
          } else {
            setIsLocationError(true);
            showSnackbar(
              "Unable to determine this address. Please move the pin or try again.",
              "error"
            );
          }
          setIsAddressResolving(false);
        }
      );
    },
    [setCurrentAddress]
  );

  const handlePlaceSelect = (place) => {
    if (!place.place_id || !placesServiceRef.current) {
      return;
    }

    const requestId = ++placeRequestRef.current;
    ++geocodeRequestRef.current;
    setIsAddressResolving(true);
    setCurrentAddress(null);
    placesServiceRef.current?.getDetails(
      {
        placeId: place.place_id,
        fields: ["name", "address_components", "geometry"],
        language: GOOGLE_GEOCODE_LANGUAGE,
      },
      (placeDetails) => {
        if (requestId !== placeRequestRef.current) return;
        setIsAddressResolving(false);
        if (!placeDetails?.geometry?.location) {
          setIsLocationError(true);
          return;
        }
        if (placeDetails?.geometry?.location) {
          const lat =
            typeof placeDetails.geometry.location.lat === "function"
              ? placeDetails.geometry.location.lat()
              : placeDetails.geometry.location.lat;
          const lng =
            typeof placeDetails.geometry.location.lng === "function"
              ? placeDetails.geometry.location.lng()
              : placeDetails.geometry.location.lng;

          // Validate coordinates are numbers
          if (
            typeof lat === "number" &&
            typeof lng === "number" &&
            !Number.isNaN(lat) &&
            !Number.isNaN(lng)
          ) {
            const position = {
              lat,
              lng,
            };
            mapCoordinatesRef.current = position;
            mapRef.current?.panTo(mapCoordinatesRef.current);
          } else {
            console.error("Invalid coordinates from place details:", {
              lat,
              lng,
            });
            return;
          }
        }
        // isLocationAvailable.current = true;
        const address = getAddressFromComponents(
          placeDetails.address_components,
          placeDetails.name
        );
        const selectedPlace = {
          ...address,
          map_locality_candidates: getGoogleLocalityCandidates(
            placeDetails.address_components
          ),
          geo_location: {
            latitude: mapCoordinatesRef.current.lat,
            longitude: mapCoordinatesRef.current.lng,
          },
        };
        setCurrentAddress(selectedPlace);
        // Place details often omit admin levels (Kuwait: no governorate), so
        // list-based countries always take the full set from a reverse geocode.
        if (
          getMissingServiceabilityFields(selectedPlace, countryDetails)
            .length ||
          needsServiceabilityResolution(selectedPlace, countryDetails)
        ) {
          resolveAddressAtCoordinates({
            lat: mapCoordinatesRef.current.lat,
            lng: mapCoordinatesRef.current.lng,
            fallbackAddress: selectedPlace,
          });
        }
        if (isHeaderMap) {
          setIsMapDisplayed(true);
        } else {
          handleAddressConfirmation(selectedPlace);
        }
        setPlacesInputText("");
      }
    );
  };

  const handleAddressSelect = async (address) => {
    try {
      if (!address.geo_location && address.area_code && isHeaderMap) {
        try {
          const response = await fetch(
            `https://maps.googleapis.com/maps/api/geocode/json?address=${address.area_code}&key=${mapApiKey}`
          );
          const data = await response.json();
          if (data.results.length > 0) {
            const { location } = data.results[0].geometry;
            const lat =
              typeof location.lat === "function"
                ? location.lat()
                : location.lat;
            const lng =
              typeof location.lng === "function"
                ? location.lng()
                : location.lng;

            // Validate coordinates are numbers
            if (
              typeof lat === "number" &&
              typeof lng === "number" &&
              !Number.isNaN(lat) &&
              !Number.isNaN(lng)
            ) {
              mapCoordinatesRef.current = {
                lat,
                lng,
              };
            } else {
              console.error("Invalid coordinates received:", { lat, lng });
              return;
            }
            const { id, ...restAddress } = address;
            setCurrentAddress({
              ...restAddress,
              geo_location: {
                latitude: mapCoordinatesRef.current.lat,
                longitude: mapCoordinatesRef.current.lng,
              },
            });
            setIsMapDisplayed(true);
            setPlacesInputText("");
          } else {
            console.warn("No results found for the provided pincode.");
          }
        } catch (error) {
          console.error("Error fetching coordinates from pincode:", error);
        }
        return;
      }

      if (!address?.is_default_address) {
        const { geo_location, ...restAddress } = address;
        const { errors } = await updateAddress(
          {
            ...restAddress,
            geo_location: geo_location || undefined,
            is_default_address: true,
          },
          address.id
        );
        if (!errors) {
          fetchAddresses();
          await onConfirm(address);
        }
      } else {
        await onConfirm(address);
      }
    } catch (error) {
      showSnackbar(
        error?.message || "Unable to apply location. Please try again.",
        "error"
      );
    }
  };

  const handleServiceabilityFormSubmit = async (values) => {
    const updatedAddress = {
      ...(isValidationError
        ? { geo_location: currentAddress?.geo_location }
        : {}),
      ...values,
    };
    setCurrentAddress(updatedAddress);
    try {
      await onConfirm(updatedAddress);
    } catch (error) {
      showSnackbar(
        error?.message || "Unable to apply location. Please try again.",
        "error"
      );
    }
  };

  const handleLocateClick = () => {
    if (!navigator?.geolocation || !mapApiKey) return;

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        mapRef.current?.panTo({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
      },
      (err) => {}
    );
  };

  const handleAddressConfirmation = async (
    mapAddress = currentAddressRef.current
  ) => {
    if (!mapAddress) {
      showSnackbar(
        "Please select a more precise location or move the pin to determine the location.",
        "error"
      );
      return;
    }
    if (isConfirming || isAddressResolving) return;
    setIsConfirming(true);
    confirmingRef.current = true;
    try {
      // Send Fynd's names, not Google's (cached; no request for pincode countries).
      const addressToValidate = await resolveMapServiceabilityFields(
        fpi,
        mapAddress,
        countryDetails
      );
      if (mapAddress !== currentAddressRef.current) return;
      const missingFields = getMissingServiceabilityFields(
        addressToValidate,
        countryDetails
      );
      if (missingFields.length) {
        showSnackbar(
          `Please select a more precise location or move the pin to determine the ${missingFields.join(", ")}.`,
          "error"
        );
        return;
      }
      const {
        address,
        address1,
        address2,
        area,
        landmark,
        area_code,
        sector,
        city,
        state,
        name,
        phone,
        email,
        country_iso_code,
      } = addressToValidate;
      const { data, errors } = await fpi.executeGQL(VALIDATE_ADDRESS, {
        countryIsoCode: country_iso_code,
        templateName: "plp",
        validateAddressRequestInput: {
          ...{
            address,
            address1,
            address2,
            area,
            landmark,
            sector,
            city,
            state,
            name,
            phone,
            email,
          },
          // Postcode-less countries (e.g. AE) must not send pincode: null.
          ...(area_code ? { pincode: area_code } : {}),
        },
      });
      // The user may move the map while validation is in flight. Require a
      // new confirmation for the updated pin instead of applying the old one.
      if (mapAddress !== currentAddressRef.current) return;
      if (errors?.length) {
        const errorMessage =
          errors[0]?.message || "Failed to validate address. Please try again.";
        showSnackbar(errorMessage, "error");
        setIsValidationError(true);
        // Only hide the map if map is not enabled (isHeaderMap is false)
        if (!isHeaderMap) {
          setIsMapDisplayed(false);
        }
        return;
      }
      await onConfirm(addressToValidate);
      return data;
    } catch (error) {
      showSnackbar(
        error?.message || "Unable to apply location. Please try again.",
        "error"
      );
    } finally {
      confirmingRef.current = false;
      setIsConfirming(false);
    }
  };

  const GoogleMapProps = useMemo(
    () => ({
      onLoad: (map) => {
        mapRef.current = map;
      },
      onIdle: () => {
        if (mapRef.current) {
          const newCenter = mapRef.current.getCenter();
          const lat = newCenter.lat();
          const lng = newCenter.lng();
          if (
            mapCoordinatesRef.current?.lat !== lat ||
            mapCoordinatesRef.current?.lng !== lng ||
            !currentAddressRef.current
          ) {
            mapCoordinatesRef.current = { lat, lng };
            resolveAddressAtCoordinates({ lat, lng });
          }
          // isLocationAvailable.current = false;
        }
      },
    }),
    [resolveAddressAtCoordinates]
  );

  const AutocompleteProps = useMemo(
    () => ({
      onPlaceSelected: (place) => {
        if (place?.geometry?.location) {
          const { location } = place.geometry;
          const lat =
            typeof location.lat === "function" ? location.lat() : location.lat;
          const lng =
            typeof location.lng === "function" ? location.lng() : location.lng;

          // Validate coordinates are numbers
          if (
            typeof lat === "number" &&
            typeof lng === "number" &&
            !Number.isNaN(lat) &&
            !Number.isNaN(lng)
          ) {
            mapRef.current?.panTo({
              lat,
              lng,
            });
          } else {
            console.error("Invalid coordinates from autocomplete place:", {
              lat,
              lng,
            });
          }
        } else {
          console.error("No geometry available for selected place");
        }
      },
    }),
    []
  );

  const displayAddress = useMemo(() => {
    if (!currentAddress) return null;
    return {
      addressLine1: [currentAddress.address, currentAddress.area]
        .filter(Boolean)
        .join(", "),
      addressLine2: [
        currentAddress.landmark,
        currentAddress.city,
        currentAddress.state,
        currentAddress.area_code,
      ]
        .filter(Boolean)
        .join(", "),
    };
  }, [currentAddress]);

  const locationModal = (
    <Modal
      isOpen={isOpen}
      closeOnMobileNavigation
      hideHeader
      customClassName={styles.locationModalOverlay}
      containerClassName={`${styles.locationModaContainer} ${isMapDisplayed ? styles.isMapView : ""} ${isValidationError ? styles.validationError : ""}`}
      bodyClassName={styles.locationmodalBody}
      closeDialog={onClose}
      notCloseOnclickOutside={isHeaderMap}
      ignoreClickOutsideForClass="fydrop"
    >
      {!isMapDisplayed ? (
        <div className={styles.locationInputWrapper}>
          <div
            className={`${styles.modalHeader} ${showMobileIcons && isHeaderMap && !isValidationError ? styles.mobileFooterHeader : ""}`}
          >
            <BackIcon
              className={styles.modalHeaderBackIcon}
              onClick={onClose}
            />
            <h3 className={styles.modalTitle}>Deliver to</h3>
            <button
              type="button"
              className={`${styles.mapCloseButton} ${isHeaderMap && !isValidationError ? styles.searchHeaderCloseButton : ""}`}
              onClick={onClose}
              aria-label={t("resource.common.close")}
            >
              <CloseIcon />
            </button>
          </div>
          <div className={styles.modalContent}>
            {isHeaderMap && !isValidationError ? (
              <div
                className={`${styles.locationSearchRow} ${showMobileIcons ? styles.withMobileClose : ""}`}
              >
                {isMapLoaded && (
                  <PlacesInput
                    className={styles.placesInputWrapper}
                    onChange={handlePlaceOnChange}
                    onplacesServiceReady={handlePlacesServiceReady}
                    onPlacePredictionsUpdate={handlePlacePredictionsUpdate}
                  />
                )}
                {showMobileIcons && (
                  <button
                    type="button"
                    className={`${styles.mapCloseButton} ${styles.mobileSearchCloseButton}`}
                    onClick={onClose}
                    aria-label={t("resource.common.close")}
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>
            ) : (
              <ServiceabilityInputs
                className={styles.pincodeInputWrapper}
                fpi={fpi}
                onSubmit={handleServiceabilityFormSubmit}
              />
            )}
            {isHeaderMap && !isValidationError && (
              <button
                type="button"
                className={styles.currentLocation}
                aria-label="Use Current Location"
                onClick={handleCurrentLocClick}
              >
                use my current location
              </button>
            )}
            {autoLocationError &&
              autoLocationError !== "permission_required" &&
              !isLocationError && (
                <p className={styles.errorText} role="status">
                  {t(autoLocationMessage, {
                    defaultValue: t("resource.header.location_access_failed"),
                  })}
                </p>
              )}
            {isLocationError && (
              <p className={styles.errorText}>
                We can’t access your location. Please enter it manually or allow
                access in browser
              </p>
            )}
            <div className={styles.suggestionsContainer}>
              {!isValidationError && (
                <AddressList
                  fpi={fpi}
                  className={styles.listWrapper}
                  searchText={placesInputText}
                  onSelect={handleAddressSelect}
                  onListUpdate={(list) => {
                    setIsAddressListEmpty(list.length === 0);
                  }}
                  countryCode={i18nDetails?.countryCode || countryDetails?.iso2}
                />
              )}
              {!isValidationError && (
                <ListRenderer
                  className={styles.listWrapper}
                  title="Search Results"
                  isTitle={!!address.length}
                  list={placePredictions.results}
                  getIcon={() => (
                    <span>
                      <LocationIcon />
                    </span>
                  )}
                  getKey={(i) => i.place_id}
                  getPrimaryText={(i) =>
                    i.structured_formatting?.main_text || ""
                  }
                  getSecondaryText={(i) =>
                    i.structured_formatting?.secondary_text || ""
                  }
                  onSelect={handlePlaceSelect}
                />
              )}
              {!!placesInputText &&
                !placePredictions.results?.length &&
                !placePredictions.isLoading &&
                isAddressListEmpty && <EmptyLocation />}
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.mapWrapper}>
          <div
            className={`${styles.mapHeader} ${showMobileIcons ? styles.mobileFooterHeader : ""}`}
          >
            <BackIcon
              onClick={() => {
                if (directMapEntryRef.current) {
                  onClose();
                  return;
                }
                cancelMapEntry();
                setIsMapDisplayed(false);
              }}
            />
            <h3 className={styles.title}>Location Information</h3>
            <h3 className={styles.mobileTitle}>Deliver to</h3>
            <button
              type="button"
              className={`${styles.mapCloseButton} ${styles.searchHeaderCloseButton}`}
              onClick={onClose}
              aria-label={t("resource.common.close")}
            >
              <CloseIcon />
            </button>
          </div>
          <div className={styles.mapContainer}>
            {isMapLoaded && mapCoordinatesRef.current ? (
              <>
                <GoogleMap
                  mapContainerStyle={{ width: "100%", height: "100%" }}
                  center={mapCoordinatesRef.current}
                  zoom={19}
                  options={{
                    disableDefaultUI: true,
                    gestureHandling: "greedy",
                  }}
                  {...GoogleMapProps}
                />
                <span className={styles.markerIcon}>
                  <MarkerIcon />
                  <div className={styles.markerLabel}>
                    <div>Your order will be delivered here</div>
                    <div className={styles.markerLabelText}>
                      Move pin to your exact location
                    </div>
                  </div>
                </span>
                <FyButton
                  aria-label="Use Current Location"
                  onClick={handleLocateClick}
                  className={`${styles.locateIconBtn} ${isMapCountryError && styles.locationError}`}
                >
                  <LocateIcon />
                </FyButton>
                {isMapCountryError && (
                  <p
                    className={styles.countryError}
                  >{`Please select a location within ${countryDetails.display_name}`}</p>
                )}
              </>
            ) : (
              <Shimmer width="100%" height="100%" />
            )}
            <div className={styles.mapSearchRow}>
              {isMapLoaded && mapCoordinatesRef.current && (
                <div className={styles.autocompleteWrapper}>
                  <SearchIcon className={styles.autocompleteIcon} />
                  <Autocomplete
                    className={styles.autocompleteInput}
                    placeholder="Search for pincode, area, street name..."
                    options={{
                      componentRestrictions: {
                        country: i18nDetails?.countryCode,
                      },
                      types: ["geocode", "establishment"],
                    }}
                    {...AutocompleteProps}
                  />
                </div>
              )}
              {showMobileIcons && (
                <button
                  type="button"
                  className={`${styles.mapCloseButton} ${styles.mobileSearchCloseButton} ${styles.mapSearchCloseButton}`}
                  onClick={onClose}
                  aria-label={t("resource.common.close")}
                >
                  <CloseIcon />
                </button>
              )}
            </div>
          </div>
          <div className={styles.mapFooter}>
            {displayAddress && (
              <div className={styles.addressContainer}>
                <span>
                  <LocationPinIcon className={styles.locationPinIcon} />
                </span>
                <div className={styles.address}>
                  {!!displayAddress.addressLine1 && (
                    <h4 className={styles.title}>
                      {displayAddress.addressLine1}
                    </h4>
                  )}
                  {!!displayAddress.addressLine2 && (
                    <p className={styles.subTitle}>
                      {displayAddress.addressLine2}
                    </p>
                  )}
                </div>
              </div>
            )}
            {!!currentAddress &&
              !isAddressResolving &&
              !isResolvingServiceability &&
              !isMapCountryError &&
              !!missingServiceabilityFields.length && (
                <p className={styles.errorText} role="status">
                  {`Please move the pin to a more precise location to determine the ${missingServiceabilityFields.join(", ")}.`}
                </p>
              )}
            <FyButton
              onClick={() => handleAddressConfirmation()}
              disabled={
                isMapCountryError ||
                isConfirming ||
                isAddressResolving ||
                isResolvingServiceability ||
                !mapCoordinatesRef.current ||
                !!missingServiceabilityFields.length
              }
            >
              CONFIRM
            </FyButton>
          </div>
        </div>
      )}
    </Modal>
  );

  if (typeof document === "undefined") {
    return locationModal;
  }

  return createPortal(locationModal, document.body);
}

export default LocationModal;
