import { Link } from 'wouter';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Droplet, ArrowUpDown } from 'lucide-react';

export default function LiquidityPoolManager() {
  return (
    <Link href="/pool-manager">
      <Card className="border-2 border-blue-200 bg-gradient-to-r from-blue-50 to-cyan-50 hover:shadow-md transition-shadow cursor-pointer">
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-blue-500 flex items-center justify-center">
                <Droplet className="w-6 h-6 text-white" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900">Liquidity Pool Manager</h3>
                <p className="text-sm text-gray-600">
                  Manage Uniswap V3 STB/USDC liquidity pool
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" className="border-blue-300 text-blue-600 hover:bg-blue-50">
              Manage Pool <ArrowUpDown className="w-4 h-4 ml-1" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
