using System.Security.Cryptography;
using System.Text;

namespace CaptionExtracter;

public static class AccountSecurity
{
    public const string StampClaim = "caption.credentials";
    // The encrypted cookie contains a one-way stamp, never the stored password hash.
    public static string Stamp(Account account) => Convert.ToHexString(SHA256.HashData(
        Encoding.UTF8.GetBytes(account.Id + "\n" + account.PasswordHash)));

    public static bool Matches(Account account, string? stamp)
    {
        if (stamp is null || stamp.Length != 64) return false;
        return CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Stamp(account)), Encoding.ASCII.GetBytes(stamp));
    }
}
