import { createContext, useContext } from "react";
import { publicBusiness } from "@backend/utils/business";

export const BusinessContext = createContext(publicBusiness());
export const useBusiness = () => useContext(BusinessContext);
