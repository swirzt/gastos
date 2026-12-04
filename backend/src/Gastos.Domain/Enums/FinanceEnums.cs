namespace Gastos.Domain.Enums;

public enum OriginKind
{
    Cash = 0,
    Digital = 1,
    Bank = 2
}

public enum CurrencyCode
{
    ARS = 0,
    USD = 1
}

public enum CategoryFlow
{
    In = 0,
    Out = 1,
    Both = 2
}

public enum TransactionType
{
    In = 0,
    Out = 1,
    Transfer = 2,
    Exchange = 3
}

public enum ExpenseGroupStatus
{
    Open = 0,
    Settled = 1
}

public enum CardInstallmentStatus
{
    Pending = 0,
    Paid = 1
}

public enum CardStatementAdjustmentKind
{
    Tax = 0,
    UsdTaxRefundable = 1,
    Credit = 2,
    MinorUntracked = 3
}

public enum CardStatementAdjustmentStatus
{
    Pending = 0,
    Paid = 1
}

public enum FixedFrequency
{
    Monthly = 0,
    Annual = 1
}

public enum FixedPaymentMode
{
    Direct = 0,
    CreditCard = 1
}

public enum FixedEntryStatus
{
    Pending = 0,
    Paid = 1,
    NotApplicable = 2,
    Deferred = 3
}

public enum ExchangeRateType
{
    Oficial = 0,
    Bolsa = 1,
    Tarjeta = 2,
    Blue = 3,
    Cripto = 4
}
