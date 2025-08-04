import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import dotenv from 'dotenv';

dotenv.config();

// Types for the BitQuery response
interface Currency {
    Name: string;
    Symbol: string;
    MintAddress: string;
    Decimals: number;
    Uri: string;
    UpdateAuthority: string;
    Fungible: boolean;
}

interface TokenSupplyUpdate {
    Marketcap: string;
    Currency: Currency;
}

interface Block {
    Time: string;
    Date: string;
}

interface Transaction {
    Signature: string;
}

interface TokenSupplyUpdateItem {
    TokenSupplyUpdate: TokenSupplyUpdate;
    Block: Block;
    Transaction: Transaction;
}

interface BitQueryResponse {
    Solana: {
        TokenSupplyUpdates: TokenSupplyUpdateItem[];
    };
}

// GraphQL query
const getBitqueryQuery = (date: string, limit: number, offset: number) => {
    return `
    query MyQuery {
      Solana {
        TokenSupplyUpdates(
          orderBy: {descending: Block_Time}
          limitBy: {by: TokenSupplyUpdate_Currency_MintAddress, count: 1}
          limit: {count: ${limit}, offset: ${offset}}
          where: {TokenSupplyUpdate: {PostBalanceInUSD: {ge: "1000000", le: "10000000"}}, Transaction: {Result: {Success: true}}, Block: {Date: {after: "${date}"}}}
        ) {
          TokenSupplyUpdate {
            Marketcap: PostBalanceInUSD
            Currency {
              Name
              Symbol
              MintAddress
              Decimals
              Uri
              UpdateAuthority
              Fungible
            }
          }
          Block {
            Time
            Date
          }
          Transaction {
            Signature
          }
        }
      }
    }
    `;
}

class TokenReportGenerator {
    private bitqueryUrl = 'https://streaming.bitquery.io/eap';
    private apiKey: string;
    private allResults: TokenSupplyUpdateItem[] = [];

    constructor(apiKey: string) {
        this.apiKey = apiKey;
    }

    async fetchTokenSupplyUpdates(): Promise<TokenSupplyUpdateItem[]> {
        console.log('Starting to fetch token supply updates from BitQuery...');

        let hasMoreData = true;
        let offset = 0;
        const limit = 1000;

        while (hasMoreData) {
            try {
                console.log(`Fetching batch ${Math.floor(offset / limit) + 1}...`);

                const response = await axios.post(
                    this.bitqueryUrl,
                    {
                        query: getBitqueryQuery("2025-07-27", limit, offset),
                        variables: {}
                    },
                    {
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${this.apiKey}`
                        }
                    }
                );

                const data: BitQueryResponse = response.data.data;
                const tokenUpdates = data.Solana.TokenSupplyUpdates;

                if (tokenUpdates.length === 0) {
                    console.log('No more data to fetch.');
                    hasMoreData = false;
                } else {
                    this.allResults.push(...tokenUpdates);
                    console.log(`Fetched ${tokenUpdates.length} records. Total: ${this.allResults.length}`);

                    // If we got less than the limit, we've reached the end
                    offset += limit;
                }

                // Add a small delay to avoid rate limiting
                await new Promise(resolve => setTimeout(resolve, 1000));

            } catch (error) {
                console.error('Error fetching data from BitQuery:', error);
                if (axios.isAxiosError(error)) {
                    console.error('Response data:', error.response?.data);
                }
                throw error;
            }
        }

        console.log(`Total records fetched: ${this.allResults.length}`);
        return this.allResults;
    }

    saveToCSV(data: TokenSupplyUpdateItem[], filename: string = 'token_supply_updates.csv'): void {
        console.log(`Saving ${data.length} records to CSV...`);

        // CSV headers
        const headers = [
            'Token_Name',
            'Token_Symbol',
            'Mint_Address',
            'Uri',
            'Marketcap_USD'
        ];

        // Convert data to CSV rows
        const csvRows = data.map(item => [
            item.TokenSupplyUpdate.Currency.Name,
            item.TokenSupplyUpdate.Currency.Symbol,
            item.TokenSupplyUpdate.Currency.MintAddress,
            item.TokenSupplyUpdate.Currency.Uri,
            item.TokenSupplyUpdate.Marketcap
        ]);

        // Combine headers and rows
        const csvContent = [headers, ...csvRows]
            .map(row => row.map(field => `"${field}"`).join(','))
            .join('\n');

        // Write to file
        const filePath = path.join(process.cwd(), filename);
        fs.writeFileSync(filePath, csvContent, 'utf8');

        console.log(`CSV file saved successfully: ${filePath}`);
    }

    async generateReport(): Promise<void> {
        try {
            const data = await this.fetchTokenSupplyUpdates();
            this.saveToCSV(data);

            // Generate filename with date
            const date = new Date().toISOString().split('T')[0];
            const filename = `log/token_supply_updates_${date}.csv`;
            this.saveToCSV(data, filename);

            console.log('Report generation completed successfully!');
        } catch (error) {
            console.error('Failed to generate report:', error);
            throw error;
        }
    }
}

// Main execution function
async function main() {
    // Get API key from environment variable
    const apiKey = process.env.BITQUERY_API_KEY;

    if (!apiKey) {
        console.error('Error: BITQUERY_API_KEY environment variable is required.');
        console.log('Please set your BitQuery API key:');
        console.log('export BITQUERY_API_KEY="your-api-key-here"');
        process.exit(1);
    }

    const reportGenerator = new TokenReportGenerator(apiKey);
    await reportGenerator.generateReport();
}

// Run the script if called directly
if (require.main === module) {
    main().catch(error => {
        console.error('Script failed:', error);
        process.exit(1);
    });
    
    setInterval(() => {
        main().catch(error => {
            console.error('Script failed:', error);
            process.exit(1);
        });
    }, 1000 * 60 * 60 * 24);
}

export { TokenReportGenerator };
