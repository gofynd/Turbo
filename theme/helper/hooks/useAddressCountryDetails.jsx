import { useEffect, useState } from "react";
import { COUNTRY_DETAILS } from "../../queries/internationlQuery";

// Editing an address must use its own country schema without changing the
// delivery country or relying on a country selected in the storefront header.
export const useAddressCountryDetails = ({ fpi, countryIso, fallback }) => {
  const iso = String(countryIso || fallback?.iso2 || "").toUpperCase();
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const fallbackMatches = fallback?.iso2?.toUpperCase() === iso;

  useEffect(() => {
    if (!iso || fallbackMatches) return;
    let active = true;
    setResult(null);
    fpi
      .executeGQL(
        COUNTRY_DETAILS,
        { countryIsoCode: iso },
        { skipStoreUpdate: true }
      )
      .then((response) => {
        if (!active) return;
        const country = response?.data?.country;
        if (response?.errors?.length || country?.iso2?.toUpperCase() !== iso) {
          throw new Error("Unable to load the address country.");
        }
        setResult({ iso, country });
      })
      .catch(() => {
        if (active) setResult({ iso, error: true });
      });
    return () => {
      active = false;
    };
  }, [fpi, iso, fallbackMatches, attempt]);

  let countryDetails = null;
  if (fallbackMatches) countryDetails = fallback;
  else if (result?.iso === iso) countryDetails = result.country;

  return {
    countryDetails,
    error: !fallbackMatches && result?.iso === iso && result.error,
    retry: () => setAttempt((value) => value + 1),
  };
};
