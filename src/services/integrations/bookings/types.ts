export type IntegrationBillingMode = 'PAY_NOW' | 'INVOICE_TERMS';

export type IntegrationPassengerInput = {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
};

export type IntegrationProcurementInput = {
  poNumber?: string;
  costCentreCode?: string;
  projectCode?: string;
  clientInternalReference?: string;
};

export type CreateIntegrationBookingInput = {
  quoteId: string;
  externalReference: string;
  idempotencyKey?: string;
  billingMode: IntegrationBillingMode;
  osOrganisationId?: string;
  osServiceOrderId?: string;
  passenger?: IntegrationPassengerInput;
  passengerCount?: number;
  bagCount?: number;
  notes?: string;
  procurement?: IntegrationProcurementInput;
};

export type IntegrationBookingResponseData = {
  bookingId: string;
  reference: string;
  status: string;
  amount: number;
  currency: string;
  externalReference: string;
  quoteId: string;
  billingMode: IntegrationBillingMode;
  payment: {
    required: boolean;
    type: 'payment_intent' | 'none';
  };
};
