import React, { createContext, useContext } from 'react';

export const AcoustiContext = createContext({
  currentMeasurement: null,
  onMeasurementComplete: () => {},
  onCompareRooms: () => {},
});

export const useAcousti = () => useContext(AcoustiContext);
