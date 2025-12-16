// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, euint64, externalEuint32, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract LogisticsDemandSafe is ZamaEthereumConfig {

    struct DemandRecord {
        string region;
        string product;
        euint32 encryptedDemand;
        euint32 encryptedInventory;
        euint64 encryptedCapacity;
        uint256 publicTimestamp;
        address contributor;
        bool finalized;
    }

    struct ForecastResult {
        euint64 encryptedTotalDemand;
        euint64 encryptedTotalInventory;
        euint64 encryptedUtilization;
        bool published;
    }

    mapping(bytes32 => DemandRecord) private demandRecords;
    mapping(bytes32 => ForecastResult) private forecasts;

    bytes32[] private recordIds;
    bytes32[] private forecastIds;

    event DemandSubmitted(bytes32 indexed recordId, address indexed contributor);
    event ForecastComputed(bytes32 indexed forecastId);
    event ForecastPublished(bytes32 indexed forecastId);

    constructor() ZamaEthereumConfig() {}

    function submitDemand(
        string calldata region,
        string calldata product,
        externalEuint32 encryptedDemand,
        bytes calldata demandProof,
        externalEuint32 encryptedInventory,
        bytes calldata inventoryProof,
        externalEuint64 encryptedCapacity,
        bytes calldata capacityProof
    ) external {
        euint32 demand = FHE.fromExternal(encryptedDemand, demandProof);
        euint32 inventory = FHE.fromExternal(encryptedInventory, inventoryProof);
        euint64 capacity = FHE.fromExternal(encryptedCapacity, capacityProof);

        require(FHE.isInitialized(demand), "Invalid demand");
        require(FHE.isInitialized(inventory), "Invalid inventory");
        require(FHE.isInitialized(capacity), "Invalid capacity");

        bytes32 recordId = keccak256(
            abi.encodePacked(region, product, msg.sender, block.timestamp)
        );

        DemandRecord storage record = demandRecords[recordId];
        require(record.contributor == address(0), "Record exists");

        record.region = region;
        record.product = product;
        record.encryptedDemand = demand;
        record.encryptedInventory = inventory;
        record.encryptedCapacity = capacity;
        record.publicTimestamp = block.timestamp;
        record.contributor = msg.sender;
        record.finalized = false;

        FHE.allowThis(record.encryptedDemand);
        FHE.allowThis(record.encryptedInventory);
        FHE.allowThis(record.encryptedCapacity);

        recordIds.push(recordId);

        emit DemandSubmitted(recordId, msg.sender);
    }

    function finalizeRecord(bytes32 recordId) external {
        DemandRecord storage record = demandRecords[recordId];
        require(record.contributor == msg.sender, "Not owner");
        require(!record.finalized, "Already finalized");

        record.finalized = true;
    }

    function computeForecast(bytes32[] calldata inputRecordIds) external {
        euint64 totalDemand = FHE.asEuint64(0);
        euint64 totalInventory = FHE.asEuint64(0);
        euint64 totalCapacity = FHE.asEuint64(0);

        for (uint256 i = 0; i < inputRecordIds.length; i++) {
            DemandRecord storage record = demandRecords[inputRecordIds[i]];
            require(record.finalized, "Unfinalized record");

            totalDemand = FHE.add(
                totalDemand,
                FHE.asEuint64(record.encryptedDemand)
            );

            totalInventory = FHE.add(
                totalInventory,
                FHE.asEuint64(record.encryptedInventory)
            );

            totalCapacity = FHE.add(
                totalCapacity,
                record.encryptedCapacity
            );
        }

        euint64 utilization = FHE.div(
            totalDemand,
            FHE.max(totalCapacity, FHE.asEuint64(1))
        );

        bytes32 forecastId = keccak256(
            abi.encodePacked(block.timestamp, inputRecordIds.length)
        );

        ForecastResult storage forecast = forecasts[forecastId];
        require(!forecast.published, "Forecast exists");

        forecast.encryptedTotalDemand = totalDemand;
        forecast.encryptedTotalInventory = totalInventory;
        forecast.encryptedUtilization = utilization;
        forecast.published = false;

        FHE.allowThis(forecast.encryptedTotalDemand);
        FHE.allowThis(forecast.encryptedTotalInventory);
        FHE.allowThis(forecast.encryptedUtilization);

        forecastIds.push(forecastId);

        emit ForecastComputed(forecastId);
    }

    function publishForecast(bytes32 forecastId) external {
        ForecastResult storage forecast = forecasts[forecastId];
        require(!forecast.published, "Already published");

        forecast.published = true;

        FHE.makePubliclyDecryptable(forecast.encryptedTotalDemand);
        FHE.makePubliclyDecryptable(forecast.encryptedTotalInventory);
        FHE.makePubliclyDecryptable(forecast.encryptedUtilization);

        emit ForecastPublished(forecastId);
    }

    function getEncryptedForecast(bytes32 forecastId)
        external
        view
        returns (
            euint64 totalDemand,
            euint64 totalInventory,
            euint64 utilization,
            bool published
        )
    {
        ForecastResult storage forecast = forecasts[forecastId];
        return (
            forecast.encryptedTotalDemand,
            forecast.encryptedTotalInventory,
            forecast.encryptedUtilization,
            forecast.published
        );
    }

    function getDemandRecord(bytes32 recordId)
        external
        view
        returns (
            string memory region,
            string memory product,
            uint256 timestamp,
            address contributor,
            bool finalized
        )
    {
        DemandRecord storage record = demandRecords[recordId];
        return (
            record.region,
            record.product,
            record.publicTimestamp,
            record.contributor,
            record.finalized
        );
    }

    function getAllRecordIds() external view returns (bytes32[] memory) {
        return recordIds;
    }

    function getAllForecastIds() external view returns (bytes32[] memory) {
        return forecastIds;
    }

    function isActive() external pure returns (bool) {
        return true;
    }
}
